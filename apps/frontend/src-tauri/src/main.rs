#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use reqwest::Client;
use serde::Serialize;
use serde_json::Value;
use tauri::async_runtime::Mutex;

/// Champion select is polled twice a second; an answer later than this is
/// stale anyway, and waiting longer only delays the next poll.
const LCU_POLL_TIMEOUT: Duration = Duration::from_secs(5);
/// Anything else, including a 200-game history the client may be slow to
/// assemble while a game is loading.
const LCU_TIMEOUT: Duration = Duration::from_secs(30);
const WEB_TIMEOUT: Duration = Duration::from_secs(15);
/// A cold PowerShell on a busy PC takes a few seconds; WMI stuck for longer
/// would otherwise hold every client call behind it.
const LOOKUP_TIMEOUT: Duration = Duration::from_secs(10);
/// While the client is closed, how long a failed lookup is trusted before
/// PowerShell is started again.
const LOOKUP_RETRY: Duration = Duration::from_secs(3);

#[derive(Default)]
struct LcuCache {
    data: Option<LcuData>,
    failed_at: Option<Instant>,
}

struct AppState {
    lcu_data: Mutex<LcuCache>,
    /// Talks to the local League client, whose certificate is self-signed.
    client: Client,
    /// Talks to the internet, so it verifies certificates like any other.
    web_client: Client,
}

#[derive(Serialize, Debug, Clone)]
struct LcuData {
    port: u16,
    password: String,
    username: String,
}

/// Runs a command and returns what it printed, or gives up after `limit`.
/// Its output is read on another thread, so a long one cannot fill the pipe
/// and keep the command from ending.
fn stdout_within(mut command: std::process::Command, limit: Duration) -> Result<Vec<u8>, String> {
    use std::io::Read;
    use std::process::Stdio;

    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Could not run command: {e}"))?;
    let mut stdout = child.stdout.take().ok_or("Could not read command output")?;
    let reader = std::thread::spawn(move || {
        let mut out = Vec::new();
        let _ = stdout.read_to_end(&mut out);
        out
    });

    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < limit => {
                std::thread::sleep(Duration::from_millis(25))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Looking up the client took too long".into());
            }
        }
    }
    Ok(reader.join().unwrap_or_default())
}

fn get_league_lcu_data() -> Result<LcuData, String> {
    #[cfg(not(target_os = "windows"))]
    let output = {
        let mut command = std::process::Command::new("sh");
        command
            .arg("-lc")
            .arg("ps axww -o args | grep -F 'LeagueClientUx ' | grep -v grep | head -n 1");
        stdout_within(command, LOOKUP_TIMEOUT)?
    };

    #[cfg(target_os = "windows")]
    let output = {
        const QUERY: &str = "Get-CimInstance -Query \"SELECT * from Win32_Process WHERE name LIKE 'LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine";
        let powershell = |program: &str| {
            let mut command = std::process::Command::new(program);
            // No profile: faster to start, and nothing of the user's printed
            command
                .args(["-NoProfile", "-Command", QUERY])
                .creation_flags(0x08000000); // CREATE_NO_WINDOW
            command
        };
        match stdout_within(powershell("powershell"), LOOKUP_TIMEOUT) {
            Ok(output) => output,
            Err(_) => stdout_within(
                powershell("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell"),
                LOOKUP_TIMEOUT,
            )?,
        }
    };

    let output_str = String::from_utf8_lossy(&output);

    let port_regex = "--app-port=([0-9]+)";
    let password_regex = "--remoting-auth-token=([a-zA-Z0-9_-]+)";

    let port: u16 = regex::Regex::new(port_regex)
        .expect("Could not create port regex")
        .captures(&output_str)
        // Never the output itself: it holds the client's password
        .ok_or("League client not found")?
        .get(1)
        .ok_or_else(|| "Could not find port")?
        .as_str()
        .parse()
        .map_err(|_| "Could not parse port")?;

    let password = regex::Regex::new(password_regex)
        .expect("Could not create password regex")
        .captures(&output_str)
        .ok_or_else(|| "Could not find password")?
        .get(1)
        .ok_or_else(|| "Could not find password")?
        .as_str()
        .to_owned();

    Ok(LcuData {
        port,
        password,
        username: "riot".to_owned(),
    })
}

/// The client's port and password, looked up once and kept until a request
/// fails in a way that suggests the client restarted.
///
/// The lock is held only while reading them, never during a request: a slow
/// answer from the client must not hold up every other call behind it.
async fn lcu_credentials(state: &tauri::State<'_, AppState>) -> Result<LcuData, String> {
    let mut cache = state.lcu_data.lock().await;

    if let Some(data) = &cache.data {
        return Ok(data.clone());
    }
    // With the client closed every poll would start PowerShell again
    if cache.failed_at.is_some_and(|t| t.elapsed() < LOOKUP_RETRY) {
        return Err("Could not get lcu data: League client not found".into());
    }

    // Spawns PowerShell: run it off the async workers
    let found = tauri::async_runtime::spawn_blocking(get_league_lcu_data)
        .await
        .map_err(|e| format!("Could not look up the client: {e}"))
        .and_then(|r| r.map_err(|e| "Could not get lcu data: ".to_owned() + &e));
    match found {
        Ok(data) => {
            cache.failed_at = None;
            cache.data = Some(data.clone());
            Ok(data)
        }
        Err(e) => {
            cache.failed_at = Some(Instant::now());
            Err(e)
        }
    }
}

async fn forget_lcu_credentials(state: &tauri::State<'_, AppState>) {
    state.lcu_data.lock().await.data = None;
}

async fn get_lcu_response(
    state: &tauri::State<'_, AppState>,
    path: &str,
) -> Result<serde_json::Value, String> {
    get_lcu_response_within(state, path, LCU_TIMEOUT).await
}

async fn get_lcu_response_within(
    state: &tauri::State<'_, AppState>,
    path: &str,
    timeout: Duration,
) -> Result<serde_json::Value, String> {
    let lcu_data = lcu_credentials(state).await?;

    let res = state
        .client
        .get(format!("https://127.0.0.1:{}/{}", lcu_data.port, path))
        .basic_auth(&lcu_data.username, Some(&lcu_data.password))
        .timeout(timeout)
        .send()
        .await;

    let res = match res {
        Ok(res) => res,
        // A busy client is still the same client
        Err(e) if e.is_timeout() => {
            return Err(format!("The client did not answer {path} in time"));
        }
        Err(e) => {
            forget_lcu_credentials(state).await;
            return Err("Could not get response: ".to_owned() + &e.to_string());
        }
    };

    let status = res.status();
    let body = res
        .text()
        .await
        .map_err(|e| format!("Could not read response body: {e}"))?;

    // 404: endpoint not found
    // 403: champ-select endpoints can be forbidden when not currently in champion select
    let is_champ_select_endpoint = path.starts_with("lol-champ-select/");

    if status == reqwest::StatusCode::NOT_FOUND
        || (is_champ_select_endpoint && status == reqwest::StatusCode::FORBIDDEN)
    {
        return Ok(serde_json::Value::Null);
    }

    if status == reqwest::StatusCode::UNAUTHORIZED {
        forget_lcu_credentials(state).await;
        return Err("Unauthorized".to_owned());
    }

    if !status.is_success() {
        return Err(format!(
            "LCU returned {status}: {}",
            body.chars().take(300).collect::<String>()
        ));
    }

    let json = serde_json::from_str(&body).map_err(|e| {
        format!(
            "Could not parse json: {e}; body={}",
            body.chars().take(300).collect::<String>()
        )
    })?;

    Ok(json)
}

/// The game being recorded by the built-in recorder: FFmpeg, and its file.
#[derive(Default)]
struct RecorderState {
    current: std::sync::Mutex<Option<(std::process::Child, PathBuf)>>,
}

/// The FFmpeg shipped next to the app (a Tauri sidecar).
fn ffmpeg_path() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let path = exe
        .parent()
        .ok_or("No app folder")?
        .join("ffmpeg.exe");
    if path.is_file() {
        Ok(path)
    } else {
        Err("FFmpeg est introuvable à côté de l'app.".into())
    }
}

/// Encoders to try, best first: the graphics card's, then the processor's.
/// Each gets the screen as Direct3D frames from ddagrab.
const ENCODERS: [&[&str]; 3] = [
    &["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "28"],
    &["-c:v", "h264_amf", "-quality", "balanced", "-rc", "cqp", "-qp_i", "26", "-qp_p", "28"],
    &[
        "-vf", "hwdownload,format=bgra,format=yuv420p",
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28",
    ],
];

/// Starts recording the main screen into `folder` for a game: video only,
/// 30 images a second, in an MP4 that stays readable even if the app dies
/// mid-game. Returns the file's path.
#[tauri::command]
async fn start_recording(
    app: tauri::AppHandle,
    recorder: tauri::State<'_, RecorderState>,
    folder: String,
    game_id: u64,
) -> Result<String, String> {
    use std::process::{Command, Stdio};
    use tauri::Manager;

    if recorder.current.lock().unwrap().is_some() {
        return Err("Un enregistrement est déjà en cours.".into());
    }
    let dir = PathBuf::from(&folder);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Dossier {folder} : {e}"))?;
    app.asset_protocol_scope()
        .allow_directory(&dir, true)
        .map_err(|e| e.to_string())?;
    let ffmpeg = ffmpeg_path()?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let path = dir.join(format!("DraftGap {game_id} {stamp}.mp4"));

    for encoder in ENCODERS {
        let mut child = Command::new(&ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-y"])
            .args(["-f", "lavfi", "-i", "ddagrab=framerate=30"])
            .args(encoder)
            .args(["-movflags", "+frag_keyframe+empty_moov+default_base_moof"])
            .arg(&path)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .spawn()
            .map_err(|e| format!("FFmpeg n'a pas démarré : {e}"))?;
        // An encoder the card lacks makes FFmpeg quit at once
        tauri::async_runtime::spawn_blocking(|| std::thread::sleep(Duration::from_secs(2)))
            .await
            .ok();
        match child.try_wait() {
            Ok(None) => {
                *recorder.current.lock().unwrap() = Some((child, path.clone()));
                return Ok(path.to_string_lossy().into_owned());
            }
            _ => continue,
        }
    }
    Err("Aucun encodeur vidéo n'a marché sur ce PC.".into())
}

/// Stops the recording, letting FFmpeg finish the file. Returns its path,
/// or nothing when no recording was running.
#[tauri::command]
async fn stop_recording(recorder: tauri::State<'_, RecorderState>) -> Result<Option<String>, String> {
    let Some((mut child, path)) = recorder.current.lock().unwrap().take() else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Write;
        // "q" asks FFmpeg to stop cleanly; kill it if it does not
        if let Some(stdin) = child.stdin.as_mut() {
            let _ = stdin.write_all(b"q");
            let _ = stdin.flush();
        }
        for _ in 0..100 {
            if let Ok(Some(_)) = child.try_wait() {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = child.kill();
        let _ = child.wait();
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VideoFile {
    path: String,
    modified_ms: u64,
    size_bytes: u64,
}

const VIDEO_EXTENSIONS: [&str; 3] = ["mp4", "mkv", "webm"];

fn collect_videos(dir: &Path, depth: u32, out: &mut Vec<VideoFile>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() {
            if depth > 0 {
                collect_videos(&path, depth - 1, out);
            }
            continue;
        }
        let is_video = path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| VIDEO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()));
        if !is_video {
            continue;
        }
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        out.push(VideoFile {
            path: path.to_string_lossy().into_owned(),
            modified_ms,
            size_bytes: meta.len(),
        });
    }
}

/// The game recordings in the folders chosen in the settings (yours, and a
/// partner's synced one), a few levels deep. Opens those folders, and only
/// those, to the video player.
#[tauri::command]
async fn list_videos(app: tauri::AppHandle, folders: Vec<String>) -> Result<Vec<VideoFile>, String> {
    use tauri::Manager;
    let mut out = Vec::new();
    for folder in folders {
        let dir = PathBuf::from(&folder);
        if !dir.is_dir() {
            continue;
        }
        app.asset_protocol_scope()
            .allow_directory(&dir, true)
            .map_err(|e| format!("Could not open {folder}: {e}"))?;
        let found = tauri::async_runtime::spawn_blocking(move || {
            let mut files = Vec::new();
            collect_videos(&dir, 3, &mut files);
            files
        })
        .await
        .map_err(|e| format!("Could not read {folder}: {e}"))?;
        out.extend(found);
    }
    Ok(out)
}

/// Where the app may write in the client: its own rune page, the spells of
/// the player's pick, and item sets. Nothing else can be changed from here.
const LCU_WRITABLE: [&str; 3] = [
    "lol-perks/v1/pages",
    "lol-champ-select/v1/session/my-selection",
    "lol-item-sets/v1/item-sets/",
];

/// Writes to the client for the build import: POST, PUT, PATCH or DELETE on
/// one of the paths above. Returns the client's answer, `null` when empty.
#[tauri::command]
async fn lcu_write(
    state: tauri::State<'_, AppState>,
    method: String,
    path: String,
    body: Option<Value>,
) -> Result<Value, String> {
    if !LCU_WRITABLE.iter().any(|p| path.starts_with(p)) || path.contains("..") {
        return Err(format!("Writing to {path} is not allowed"));
    }
    let method = match method.as_str() {
        "POST" => reqwest::Method::POST,
        "PUT" => reqwest::Method::PUT,
        "PATCH" => reqwest::Method::PATCH,
        "DELETE" => reqwest::Method::DELETE,
        _ => return Err(format!("Method {method} is not allowed")),
    };
    let lcu_data = lcu_credentials(&state).await?;
    let mut request = state
        .client
        .request(method, format!("https://127.0.0.1:{}/{}", lcu_data.port, path))
        .basic_auth(&lcu_data.username, Some(&lcu_data.password))
        .timeout(LCU_TIMEOUT);
    if let Some(body) = body {
        request = request.json(&body);
    }
    let res = request.send().await.map_err(|e| {
        if e.is_timeout() {
            format!("The client did not answer {path} in time")
        } else {
            format!("Could not reach the client: {e}")
        }
    })?;
    let status = res.status();
    let text = res
        .text()
        .await
        .map_err(|e| format!("Could not read response body: {e}"))?;
    if !status.is_success() {
        return Err(format!(
            "LCU returned {status}: {}",
            text.chars().take(300).collect::<String>()
        ));
    }
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|e| format!("Could not parse json: {e}"))
}

/// Reads any client path needed by the build import (rune pages, item sets).
#[tauri::command]
async fn lcu_read(state: tauri::State<'_, AppState>, path: String) -> Result<Value, String> {
    if !(LCU_WRITABLE.iter().any(|p| path.starts_with(p)) || path == "lol-perks/v1/inventory")
        || path.contains("..")
    {
        return Err(format!("Reading {path} is not allowed"));
    }
    get_lcu_response(&state, &path).await
}

#[tauri::command]
async fn get_champ_select_session(
    state: tauri::State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    get_lcu_response_within(&state, "lol-champ-select/v1/session", LCU_POLL_TIMEOUT).await
}

/// The game being loaded or played: its id, queue and both teams. Polled
/// only outside champion select, to tell when a game starts.
#[tauri::command]
async fn get_gameflow_session(
    state: tauri::State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    get_lcu_response_within(&state, "lol-gameflow/v1/session", LCU_POLL_TIMEOUT).await
}

#[tauri::command]
async fn get_current_summoner(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(&state, "lol-summoner/v1/current-summoner").await
}

#[tauri::command]
async fn get_grid_champions(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(&state, "lol-champ-select/v1/all-grid-champions").await
}

#[tauri::command]
async fn get_pickable_champion_ids(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(&state, "lol-champ-select/v1/pickable-champion-ids").await
}

/// The client's friend list: Riot IDs and puuids. The duo page finds the
/// partner it is set up for in it.
#[tauri::command]
async fn get_friends(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(&state, "lol-chat/v1/friends").await
}

#[tauri::command]
async fn get_champion_mastery(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(
        &state,
        "lol-champion-mastery/v1/local-player/champion-mastery",
    )
    .await
}

#[tauri::command]
async fn get_match_history(
    state: tauri::State<'_, AppState>,
    beg_index: u32,
    end_index: u32,
) -> Result<Value, String> {
    get_lcu_response(
        &state,
        &format!(
            "lol-match-history/v1/products/lol/current-summoner/matches?begIndex={}&endIndex={}",
            beg_index, end_index
        ),
    )
    .await
}

/// Another player's recent games, by their puuid: what the client shows on a
/// profile. The Nuzlocke reads a premade's run from it.
#[tauri::command]
async fn get_player_match_history(
    state: tauri::State<'_, AppState>,
    puuid: String,
    beg_index: u32,
    end_index: u32,
) -> Result<Value, String> {
    // The puuid goes into the URL: only what a puuid is made of
    if !is_plain(&puuid, 100, |c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Invalid puuid".to_owned());
    }
    get_lcu_response(
        &state,
        &format!(
            "lol-match-history/v1/products/lol/{}/matches?begIndex={}&endIndex={}",
            puuid, beg_index, end_index
        ),
    )
    .await
}

/// A player's ranked queues, by puuid, yours or anyone's: tier, division and
/// LP. The duo page reads both players' climb from it.
#[tauri::command]
async fn get_ranked_stats(
    state: tauri::State<'_, AppState>,
    puuid: String,
) -> Result<Value, String> {
    if !is_plain(&puuid, 100, |c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Invalid puuid".to_owned());
    }
    get_lcu_response(&state, &format!("lol-ranked/v1/ranked-stats/{}", puuid)).await
}

/// One full game from the client's history, with all ten participants: the
/// history list only carries your own.
#[tauri::command]
async fn get_match(state: tauri::State<'_, AppState>, game_id: u64) -> Result<Value, String> {
    get_lcu_response(&state, &format!("lol-match-history/v1/games/{}", game_id)).await
}

/// Minute-by-minute gold, XP and creeps for every participant of a game.
#[tauri::command]
async fn get_match_timeline(
    state: tauri::State<'_, AppState>,
    game_id: u64,
) -> Result<Value, String> {
    get_lcu_response(
        &state,
        &format!("lol-match-history/v1/game-timelines/{}", game_id),
    )
    .await
}

/// Appends a line to the app's log file. The webview's console disappears
/// with the window, so a failure seen once is otherwise lost; this keeps it
/// readable afterwards, in the app's log directory.
// Async: file work would otherwise run on the window's thread
#[tauri::command(async)]
fn append_log(app: tauri::AppHandle, line: String) -> Result<(), String> {
    use std::io::Write;
    use tauri::Manager;

    let dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("draftgap.log");

    // Past a megabyte the file is set aside, keeping one previous generation
    if std::fs::metadata(&path).map(|m| m.len() > 1_000_000).unwrap_or(false) {
        let _ = std::fs::rename(&path, dir.join("draftgap.old.log"));
    }

    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    let line: String = line.chars().take(4000).collect();
    writeln!(file, "{line}").map_err(|e| e.to_string())
}

/// The dataset pipeline in the checkout this app was built from. This is a
/// personal build: the sync button runs the scraper from source, with the S3
/// credentials of its `.env`, rather than waiting for a scheduled run.
const DATASET_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../dataset");

static DATASET_SYNCING: AtomicBool = AtomicBool::new(false);

/// A desktop shortcut starts the app without the PATH a terminal has, so the
/// usual install location is tried before relying on it.
fn bun_path() -> PathBuf {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"));
    if let Some(home) = home {
        let exe = if cfg!(target_os = "windows") { "bun.exe" } else { "bun" };
        let path = PathBuf::from(home).join(".bun").join("bin").join(exe);
        if path.exists() {
            return path;
        }
    }
    PathBuf::from("bun")
}

/// Rebuilds and publishes one elo bracket's datasets. Every line the pipeline
/// prints is sent to the window as a `dataset-sync` event, for progress, and
/// kept in `dataset-sync.log` next to the app's log.
#[tauri::command]
async fn sync_dataset(app: tauri::AppHandle, elo: String) -> Result<(), String> {
    if !is_plain(&elo, 32, |c| c.is_ascii_lowercase() || c == '_') {
        return Err("Bracket d'elo invalide.".into());
    }
    if DATASET_SYNCING.swap(true, Ordering::SeqCst) {
        return Err("Une synchro des données est déjà en cours.".into());
    }

    let result = tauri::async_runtime::spawn_blocking(move || run_dataset_pipeline(&app, &elo))
        .await
        .map_err(|e| e.to_string())
        .and_then(|r| r);

    DATASET_SYNCING.store(false, Ordering::SeqCst);
    result
}

fn run_dataset_pipeline(app: &tauri::AppHandle, elo: &str) -> Result<(), String> {
    use std::io::{BufReader, Write};
    use std::process::{Command, Stdio};
    use tauri::{Emitter, Manager};

    let dir = Path::new(DATASET_DIR);
    if !dir.join("src").join("index.ts").exists() {
        return Err(format!("Pipeline introuvable dans {}", dir.display()));
    }

    let log_dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&log_dir).map_err(|e| e.to_string())?;
    let mut log = std::fs::File::create(log_dir.join("dataset-sync.log"))
        .map_err(|e| e.to_string())?;

    let mut command = Command::new(bun_path());
    command
        .args(["run", "src/index.ts", "--elo", elo])
        .current_dir(dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    command.creation_flags(0x08000000);

    let mut child = command
        .spawn()
        .map_err(|e| format!("Impossible de lancer bun : {e}"))?;

    // Read stderr on its own thread so that neither pipe can fill up and
    // stall the pipeline
    let stderr = child.stderr.take();
    let errors = std::thread::spawn(move || {
        stderr
            .map(|s| lossy_lines(BufReader::new(s)).collect::<Vec<_>>())
            .unwrap_or_default()
    });

    if let Some(stdout) = child.stdout.take() {
        for line in lossy_lines(BufReader::new(stdout)) {
            let _ = writeln!(log, "{line}");
            let _ = app.emit("dataset-sync", &line);
        }
    }
    let errors = errors.join().unwrap_or_default();
    for line in &errors {
        let _ = writeln!(log, "{line}");
    }

    let status = child.wait().map_err(|e| e.to_string())?;
    if status.success() {
        return Ok(());
    }
    let tail: Vec<&str> = errors
        .iter()
        .map(String::as_str)
        .filter(|l| !l.trim().is_empty())
        .collect();
    let tail = tail[tail.len().saturating_sub(3)..].join(" | ");
    Err(if tail.is_empty() {
        format!("La synchro a échoué ({status}).")
    } else {
        tail
    })
}

/// Lines of a pipe, with any byte that is not UTF-8 replaced: stopping at the
/// first one would leave the pipe unread and stall the process writing it.
fn lossy_lines(mut reader: impl std::io::BufRead) -> impl Iterator<Item = String> {
    std::iter::from_fn(move || {
        let mut line = Vec::new();
        match reader.read_until(b'\n', &mut line) {
            Ok(0) | Err(_) => None,
            Ok(_) => Some(
                String::from_utf8_lossy(&line)
                    .trim_end_matches(['\r', '\n'])
                    .to_owned(),
            ),
        }
    })
}

fn is_plain(value: &str, max: usize, allowed: impl Fn(char) -> bool) -> bool {
    !value.is_empty() && value.len() <= max && value.chars().all(allowed)
}

/// Lane figures at 15 minutes for one champion, from dpm.lol. Fetched here
/// rather than from the page because dpm.lol only answers its own origin.
///
/// Every argument ends up in the URL, so each is checked against what it can
/// legitimately be instead of being escaped.
#[tauri::command]
async fn get_dpm_build(
    state: tauri::State<'_, AppState>,
    champion: String,
    lane: String,
    tier: String,
    patch: String,
) -> Result<Value, String> {
    if !is_plain(&champion, 32, |c| c.is_ascii_alphanumeric())
        || !["top", "jungle", "middle", "bottom", "utility"].contains(&lane.as_str())
        || !is_plain(&tier, 32, |c| c.is_ascii_lowercase() || c == '_')
        || !is_plain(&patch, 8, |c| c.is_ascii_digit() || c == '.')
    {
        return Err("Invalid dpm.lol request".to_owned());
    }

    let res = state
        .web_client
        .get(format!(
            "https://dpm.lol/v1/builds/{champion}?lane={lane}&tier={tier}&timeframe={patch}&gameMode=ranked"
        ))
        .send()
        .await
        .map_err(|e| format!("Could not reach dpm.lol: {e}"))?;

    let status = res.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        return Ok(Value::Null);
    }
    if !status.is_success() {
        return Err(format!("dpm.lol returned {status}"));
    }

    res.json()
        .await
        .map_err(|e| format!("Could not parse dpm.lol response: {e}"))
}

/// One lolalytics build page (items, runes, spells, skills), for a champion
/// in a lane, optionally against one opponent. Fetched here because the page
/// does not answer other origins; the page parses it. `None` when lolalytics
/// has no page for it, which happens for matchups nobody plays.
///
/// Every argument ends up in the URL, so each is checked against what it can
/// legitimately be instead of being escaped.
#[tauri::command]
async fn get_lolalytics_build(
    state: tauri::State<'_, AppState>,
    champion: String,
    lane: String,
    tier: String,
    patch: String,
    vs: Option<String>,
    vs_lane: Option<String>,
) -> Result<Option<String>, String> {
    const LANES: [&str; 5] = ["top", "jungle", "middle", "bottom", "support"];
    let is_champion = |id: &str| is_plain(id, 32, |c| c.is_ascii_lowercase() || c.is_ascii_digit());
    let valid = is_champion(&champion)
        && LANES.contains(&lane.as_str())
        && is_plain(&tier, 32, |c| c.is_ascii_lowercase() || c == '_')
        && is_plain(&patch, 8, |c| c.is_ascii_digit() || c == '.')
        && match (&vs, &vs_lane) {
            (None, None) => true,
            (Some(vs), Some(vs_lane)) => is_champion(vs) && LANES.contains(&vs_lane.as_str()),
            _ => false,
        };
    if !valid {
        return Err("Invalid lolalytics request".to_owned());
    }

    // A matchup page answers 404 when a region is given, even "all", which is
    // the default anyway
    let url = match (&vs, &vs_lane) {
        (Some(vs), Some(vs_lane)) => format!(
            "https://lolalytics.com/lol/{champion}/vs/{vs}/build/?lane={lane}&vslane={vs_lane}&tier={tier}&patch={patch}"
        ),
        _ => format!(
            "https://lolalytics.com/lol/{champion}/build/?lane={lane}&tier={tier}&patch={patch}"
        ),
    };

    let res = state
        .web_client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Could not reach lolalytics: {e}"))?;

    let status = res.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !status.is_success() {
        return Err(format!("lolalytics returned {status}"));
    }

    res.text()
        .await
        .map(Some)
        .map_err(|e| format!("Could not read lolalytics page: {e}"))
}

fn main() {
    // No proxy: the client is on this machine, and a proxy that intercepts
    // TLS would see its password, since its certificate is not checked
    let client = Client::builder()
        .no_proxy()
        .danger_accept_invalid_certs(true)
        .build()
        .expect("Could not build client");

    let web_client = Client::builder()
        .user_agent("DraftGap (personal draft analyzer)")
        .timeout(WEB_TIMEOUT)
        .build()
        .expect("Could not build web client");

    let state = AppState {
        lcu_data: Mutex::new(LcuCache::default()),
        client,
        web_client,
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .manage(RecorderState::default())
        .invoke_handler(tauri::generate_handler![
            get_champ_select_session,
            get_gameflow_session,
            get_current_summoner,
            get_grid_champions,
            get_pickable_champion_ids,
            get_match_history,
            get_player_match_history,
            get_ranked_stats,
            get_friends,
            get_champion_mastery,
            get_match,
            get_match_timeline,
            get_dpm_build,
            get_lolalytics_build,
            append_log,
            sync_dataset,
            lcu_write,
            lcu_read,
            list_videos,
            start_recording,
            stop_recording
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
