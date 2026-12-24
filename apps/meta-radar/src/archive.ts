/**
 * Archive quotidienne locale, sans dépendance : ce fichier se copie seul.
 * Usage : bun archive.ts <dossier>
 *
 * Le dossier reçoit config.json (réglages), objets/ (contenus compressés, un
 * seul exemplaire par contenu) et journal.jsonl (une ligne par relevé).
 */
import {
    appendFile,
    mkdir,
    readdir,
    rename,
    stat,
    statfs,
} from "node:fs/promises";

export type Source = { nom: string; url: string; actif: boolean };
export type Config = {
    /** À false, plus rien n'est téléchargé. */
    actif: boolean;
    /** S'arrête s'il reste moins de place que ça sur le disque. */
    espaceLibreMinGo: number;
    /** S'arrête quand l'archive atteint cette taille. */
    tailleMaxGo: number;
    /** Sources ajoutées à la main. */
    autres: Source[];
};
export const DEFAULTS: Config = {
    actif: true,
    espaceLibreMinGo: 50,
    tailleMaxGo: 5,
    autres: [],
};
const GB = 1e9;
const CDRAGON = "https://raw.communitydragon.org/latest";
const DDRAGON = "https://ddragon.leagueoflegends.com";
const CHAMPIONS = ["kaisa", "kogmaw", "jinx", "xayah", "vayne", "ezreal"];

/** Données du jeu, que Riot met à disposition des projets de joueurs. */
export const gameSources = (version: string): Source[] =>
    [
        ["riot-versions", `${DDRAGON}/api/versions.json`],
        ["riot-objets", `${DDRAGON}/cdn/${version}/data/en_US/item.json`],
        [
            "riot-champions",
            `${DDRAGON}/cdn/${version}/data/en_US/championFull.json`,
        ],
        [
            "riot-runes",
            `${DDRAGON}/cdn/${version}/data/en_US/runesReforged.json`,
        ],
        ["jeu-version", `${CDRAGON}/content-metadata.json`],
        ["jeu-objets", `${CDRAGON}/game/items.cdtb.bin.json`],
        ...CHAMPIONS.map((id) => [
            `jeu-${id}`,
            `${CDRAGON}/game/data/characters/${id}/${id}.bin.json`,
        ]),
    ].map(([nom, url]) => ({ nom, url, actif: true }));

export type Entry = {
    date: string;
    nom: string;
    sha256?: string;
    octets?: number;
    nouveau?: boolean;
    erreur?: string;
};
export type Download = (url: string) => Promise<Uint8Array>;
const download: Download = async (url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`réponse ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
};
const hash = (bytes: Uint8Array) =>
    new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

export async function archive(
    folder: string,
    get: Download = download,
    freeBytes?: number,
) {
    const objects = `${folder}/objets`;
    await mkdir(objects, { recursive: true });
    const file = Bun.file(`${folder}/config.json`);
    if (!(await file.exists()))
        await Bun.write(file, JSON.stringify(DEFAULTS, null, 4));
    const config: Config = { ...DEFAULTS, ...(await file.json()) };
    if (!config.actif) return { stop: "désactivée", entries: [] as Entry[] };

    const disk = await statfs(folder);
    let free = freeBytes ?? disk.bavail * disk.bsize;
    let size = 0;
    for (const name of await readdir(objects))
        size += (await stat(`${objects}/${name}`)).size;

    const entries: Entry[] = [];
    let stop = "";
    const keep = async (source: Source) => {
        const entry: Entry = {
            date: new Date().toISOString(),
            nom: source.nom,
        };
        let bytes: Uint8Array | undefined;
        try {
            bytes = await get(source.url);
            // Une page d'erreur ne doit pas entrer dans l'archive.
            JSON.parse(new TextDecoder().decode(bytes));
            entry.sha256 = hash(bytes);
            entry.octets = bytes.length;
            const path = `${objects}/${entry.sha256}.json.gz`;
            entry.nouveau = !(await Bun.file(path).exists());
            if (entry.nouveau) {
                const packed = Bun.gzipSync(bytes as Uint8Array<ArrayBuffer>, {
                    level: 9,
                });
                if (free - packed.length < config.espaceLibreMinGo * GB)
                    stop = "disque presque plein";
                else if (size + packed.length > config.tailleMaxGo * GB)
                    stop = "taille maximale atteinte";
                if (stop) return bytes;
                // Écrit à côté, relit, puis renomme : jamais de fichier à moitié.
                const draft = `${path}.partiel`;
                await Bun.write(draft, packed);
                const back = Bun.gunzipSync(await Bun.file(draft).bytes());
                if (hash(back) !== entry.sha256)
                    throw new Error("relecture différente");
                await rename(draft, path);
                size += packed.length;
                free -= packed.length;
            }
        } catch (error) {
            delete entry.sha256;
            delete entry.nouveau;
            entry.erreur = String(
                error instanceof Error ? error.message : error,
            );
        }
        entries.push(entry);
        return bytes;
    };

    const [first, ...others] = gameSources("");
    const list = await keep(first);
    const version =
        list && !entries.at(-1)?.erreur
            ? JSON.parse(new TextDecoder().decode(list))[0]
            : undefined;
    const rest = (version ? gameSources(version) : others).filter(
        (s) => s.nom !== first.nom && (version || !s.nom.startsWith("riot-")),
    );
    for (const source of [...rest, ...config.autres.filter((s) => s.actif)]) {
        if (stop) break;
        await keep(source);
    }
    if (entries.length)
        await appendFile(
            `${folder}/journal.jsonl`,
            entries.map((e) => JSON.stringify(e) + "\n").join(""),
        );
    return { stop, entries };
}

if (import.meta.main) {
    const folder = process.argv[2];
    if (!folder) throw new Error("Donne le dossier de l'archive");
    const { stop, entries } = await archive(folder);
    const count = (f: (e: Entry) => unknown) => entries.filter(f).length;
    const line = `${new Date().toISOString()} ${count((e) => e.nouveau)} nouveaux, ${count((e) => e.nouveau === false)} déjà connus, ${count((e) => e.erreur)} erreurs${stop ? `, arrêt : ${stop}` : ""}`;
    await Bun.write(`${folder}/dernier-passage.txt`, line + "\n");
    console.log(line);
    if (count((e) => e.erreur) || (stop && stop !== "désactivée"))
        process.exitCode = 1;
}
