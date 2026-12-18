import { createSignal, For, JSXElement, Match, Show, Switch } from "solid-js";
import { Role, displayNameByRole } from "@draftgap/core/src/models/Role";
import { useNuzlocke } from "../../../contexts/NuzlockeContext";
import { useMedia } from "../../../hooks/useMedia";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { Button } from "../../common/Button";
import { Switch as Toggle } from "../../common/Switch";
import { cn } from "../../../utils/style";
import { NuzlockeSetup } from "./NuzlockeSetup";
import { RunPanel } from "./RunPanel";
import { formatDay, formatMoment } from "./format";

/** "me", a followed premade's puuid, or the form to follow one. */
type Tab = "me" | "follow" | string;

/**
 * Your run, and the runs of the premades you follow: their box, graveyard and
 * journal, read-only, kept up to date from their match history.
 */
export default function NuzlockeView() {
    const nuzlocke = useNuzlocke();
    const [tab, setTab] = createSignal<Tab>("me");

    const followedList = () => Object.values(nuzlocke.followed());
    const current = () =>
        tab() === "me" || tab() === "follow" || nuzlocke.followed()[tab()]
            ? tab()
            : "me";

    return (
        <div class="flex flex-col gap-6 font-body">
            <nav class="flex flex-wrap gap-2">
                <TabButton
                    active={current() === "me"}
                    onClick={() => setTab("me")}
                >
                    Ma run
                </TabButton>
                <For each={followedList()}>
                    {(entry) => (
                        <TabButton
                            active={current() === entry.owner.puuid}
                            onClick={() => setTab(entry.owner.puuid)}
                        >
                            {entry.owner.name.split("#")[0]}
                            <Show
                                when={
                                    nuzlocke.followedStates()[entry.owner.puuid]
                                        ?.wiped
                                }
                            >
                                <span class="text-red-400"> · wipe</span>
                            </Show>
                        </TabButton>
                    )}
                </For>
                <TabButton
                    active={current() === "follow"}
                    onClick={() => setTab("follow")}
                >
                    + Premade
                </TabButton>
            </nav>

            <Switch>
                <Match when={current() === "me"}>
                    <Show when={nuzlocke.run()} fallback={<NuzlockeSetup />}>
                        <MyRun />
                    </Show>
                </Match>
                <Match when={current() === "follow"}>
                    <FollowForm onFollowed={(puuid) => setTab(puuid)} />
                </Match>
                <Match when={nuzlocke.followed()[current()]}>
                    {(entry) => (
                        <FollowedRun
                            puuid={entry().owner.puuid}
                            onUnfollow={() => setTab("me")}
                        />
                    )}
                </Match>
            </Switch>
        </div>
    );
}

function TabButton(props: {
    active: boolean;
    onClick: () => void;
    children: JSXElement;
}) {
    return (
        <button
            type="button"
            onClick={() => props.onClick()}
            class={cn(
                "px-3 py-1 rounded-md border transition text-[13px]",
                props.active
                    ? "border-neutral-300 bg-neutral-800"
                    : "border-neutral-700 text-neutral-400 hover:text-neutral-200",
            )}
        >
            {props.children}
        </button>
    );
}

function RunTitle(props: {
    title: string;
    mode: "lane" | "hardcore";
    roles: Role[];
    subtitle: string;
}) {
    return (
        <div class="flex items-center gap-3">
            <Show
                when={props.mode === "lane"}
                fallback={
                    <span class="text-red-400 font-semibold border border-red-400/50 rounded-md px-2">
                        Hardcore
                    </span>
                }
            >
                <div class="flex gap-1">
                    <For each={props.roles}>
                        {(r) => (
                            <span title={displayNameByRole[r]}>
                                <RoleIcon role={r} class="h-8" />
                            </span>
                        )}
                    </For>
                </div>
            </Show>
            <div class="flex flex-col">
                <span class="text-[16px] font-semibold">{props.title}</span>
                <span class="text-neutral-500">{props.subtitle}</span>
            </div>
        </div>
    );
}

function MyRun() {
    const nuzlocke = useNuzlocke();
    const { isDesktop } = useMedia();
    const run = () => nuzlocke.run()!;
    const state = () => nuzlocke.state()!;

    const [confirmEnd, setConfirmEnd] = createSignal(false);
    const [code, setCode] = createSignal<string>();
    const [shareError, setShareError] = createSignal<string>();
    const [copied, setCopied] = createSignal(false);

    async function share() {
        setShareError(undefined);
        setCopied(false);
        try {
            const next = await nuzlocke.shareCode();
            setCode(next);
            await navigator.clipboard.writeText(next);
            setCopied(true);
        } catch (e) {
            // The code stays shown to copy by hand when the clipboard refuses
            if (!code()) {
                setShareError(e instanceof Error ? e.message : String(e));
            }
        }
    }

    return (
        <div class="flex flex-col gap-8">
            <header class="flex flex-wrap items-center gap-4">
                <RunTitle
                    title="Ma run"
                    mode={run().mode}
                    roles={run().roles}
                    subtitle={`Depuis le ${formatDay(run().startedAt)}`}
                />
                <div class="ml-auto flex items-center gap-2">
                    <Show
                        when={confirmEnd()}
                        fallback={
                            <Button
                                variant="secondary"
                                class="text-[13px]"
                                onClick={() => setConfirmEnd(true)}
                            >
                                {state().wiped ? "Nouvelle run" : "Abandonner"}
                            </Button>
                        }
                    >
                        <span class="text-neutral-400">
                            {state().wiped
                                ? "Archiver cette run ?"
                                : "Abandonner la run ?"}
                        </span>
                        <Button
                            class="text-[13px]"
                            onClick={() => nuzlocke.endRun()}
                        >
                            Oui
                        </Button>
                        <Button
                            variant="secondary"
                            class="text-[13px]"
                            onClick={() => setConfirmEnd(false)}
                        >
                            Non
                        </Button>
                    </Show>
                </div>
            </header>

            <section class="flex flex-col gap-2 rounded-md border border-neutral-800 p-3">
                <div class="flex flex-wrap items-center gap-3">
                    <span class="text-neutral-400 text-[13px]">
                        Partager avec tes premades
                    </span>
                    <Button
                        variant="secondary"
                        class="text-[13px]"
                        disabled={!isDesktop}
                        onClick={() => void share()}
                    >
                        Copier mon code
                    </Button>
                    <Show when={copied()}>
                        <span class="text-winrate-good text-[13px]">
                            Copié : colle-le à ton premade (Discord, chat LoL).
                        </span>
                    </Show>
                    <Show when={shareError()}>
                        <span class="text-red-400 text-[13px]">
                            {shareError()}
                        </span>
                    </Show>
                    <Show when={!isDesktop}>
                        <span class="text-neutral-500 text-[13px]">
                            Seulement dans l'app desktop : le code contient ton
                            identifiant Riot.
                        </span>
                    </Show>
                </div>
                <Show when={code()}>
                    <textarea
                        readOnly
                        rows={2}
                        value={code()}
                        onFocus={(e) => e.currentTarget.select()}
                        class="bg-neutral-900 border border-neutral-700 rounded-md px-2 py-1 font-mono break-all text-[12px]"
                    />
                </Show>
                <span class="text-neutral-500 text-[12px]">
                    Tes parties sont suivies toutes seules via ton historique.
                    Renvoie un code après un rappel, une capture libre ou une
                    correction.
                </span>
            </section>

            <RunPanel
                run={run()}
                state={state()}
                controls={{
                    revive: nuzlocke.revive,
                    capture: nuzlocke.capture,
                    kill: nuzlocke.kill,
                    undoLastAction: nuzlocke.undoLastAction,
                    toggleIgnored: nuzlocke.toggleIgnored,
                    setNickname: nuzlocke.setNickname,
                }}
                toolbar={
                    <>
                        <label class="flex items-center gap-3">
                            <Toggle
                                checked={run().onlyBox}
                                onChange={(checked: boolean) =>
                                    nuzlocke.setOnlyBox(checked)
                                }
                            />
                            <span>Ne me suggérer que ma box</span>
                        </label>
                        <SyncStatus />
                    </>
                }
            />
        </div>
    );
}

function SyncStatus() {
    const nuzlocke = useNuzlocke();
    const { isDesktop } = useMedia();

    return (
        <Show
            when={isDesktop}
            fallback={
                <span class="text-neutral-500 text-[13px]">
                    Les parties se lisent depuis le client LoL : seulement dans
                    l'app desktop.
                </span>
            }
        >
            <div class="flex items-center gap-3">
                <Button
                    variant="secondary"
                    class="text-[13px]"
                    disabled={nuzlocke.syncing()}
                    onClick={() => void nuzlocke.syncGames()}
                >
                    {nuzlocke.syncing() ? "Lecture…" : "Lire les parties"}
                </Button>
                <Show when={nuzlocke.syncError()}>
                    <span class="text-red-400 text-[13px]">
                        {nuzlocke.syncError()}
                    </span>
                </Show>
                <Show when={!nuzlocke.syncError() && nuzlocke.lastSync()}>
                    <span class="text-neutral-500 text-[13px]">
                        Lu à{" "}
                        {new Date(nuzlocke.lastSync()!).toLocaleTimeString(
                            "fr-FR",
                            { hour: "2-digit", minute: "2-digit" },
                        )}
                    </span>
                </Show>
            </div>
        </Show>
    );
}

function FollowedRun(props: { puuid: string; onUnfollow: () => void }) {
    const nuzlocke = useNuzlocke();
    const entry = () => nuzlocke.followed()[props.puuid];
    const state = () => nuzlocke.followedStates()[props.puuid];
    const [confirm, setConfirm] = createSignal(false);

    return (
        <Show when={entry() && state()}>
            <div class="flex flex-col gap-8">
                <header class="flex flex-wrap items-center gap-4">
                    <RunTitle
                        title={entry().owner.name}
                        mode={entry().run.mode}
                        roles={entry().run.roles}
                        subtitle={`Run depuis le ${formatDay(
                            entry().run.startedAt,
                        )} · code du ${formatMoment(entry().sharedAt)}`}
                    />
                    <div class="ml-auto flex items-center gap-2">
                        <Show
                            when={confirm()}
                            fallback={
                                <Button
                                    variant="secondary"
                                    class="text-[13px]"
                                    onClick={() => setConfirm(true)}
                                >
                                    Ne plus suivre
                                </Button>
                            }
                        >
                            <span class="text-neutral-400">
                                Ne plus suivre ?
                            </span>
                            <Button
                                class="text-[13px]"
                                onClick={() => {
                                    nuzlocke.unfollow(props.puuid);
                                    props.onUnfollow();
                                }}
                            >
                                Oui
                            </Button>
                            <Button
                                variant="secondary"
                                class="text-[13px]"
                                onClick={() => setConfirm(false)}
                            >
                                Non
                            </Button>
                        </Show>
                    </div>
                </header>

                <RunPanel
                    run={entry().run}
                    state={state()}
                    toolbar={
                        <>
                            <label class="flex items-center gap-3">
                                <Toggle
                                    checked={entry().run.onlyBox}
                                    onChange={(checked: boolean) =>
                                        nuzlocke.setFollowedOnlyBox(
                                            props.puuid,
                                            checked,
                                        )
                                    }
                                />
                                <span>
                                    Filtrer son slot sur sa box en champion
                                    select
                                </span>
                            </label>
                            <SyncStatus />
                            <span class="text-neutral-500 w-full text-[12px]">
                                Ses parties se mettent à jour toutes seules. Ses
                                rappels, captures libres et corrections
                                n'arrivent qu'avec un nouveau code : colle-le
                                dans « + Premade ».
                            </span>
                        </>
                    }
                />
            </div>
        </Show>
    );
}

function FollowForm(props: { onFollowed: (puuid: string) => void }) {
    const nuzlocke = useNuzlocke();
    const { isDesktop } = useMedia();
    const [text, setText] = createSignal("");
    const [error, setError] = createSignal<string>();

    function follow() {
        const known = new Set(Object.keys(nuzlocke.followed()));
        const failure = nuzlocke.importCode(text());
        setError(failure);
        if (failure) return;
        setText("");
        // The run just added or refreshed is the one not known before, or
        // the most recently shared
        const entries = Object.values(nuzlocke.followed());
        const added =
            entries.find((e) => !known.has(e.owner.puuid)) ??
            [...entries].sort((a, b) => b.sharedAt - a.sharedAt)[0];
        if (added) props.onFollowed(added.owner.puuid);
    }

    return (
        <div class="max-w-2xl flex flex-col gap-4">
            <div>
                <h2 class="text-[15px] font-semibold">Suivre un premade</h2>
                <p class="text-neutral-400 mt-1">
                    Demande-lui « Copier mon code » dans son onglet Nuzlocke et
                    colle-le ici. Tu verras sa box, son cimetière et son
                    journal, mis à jour à chaque partie depuis son historique.
                    En champion select, son slot ne te propose que sa box.
                    Coller un nouveau code de la même personne met sa run à
                    jour.
                </p>
            </div>
            <textarea
                rows={3}
                value={text()}
                onInput={(e) => setText(e.currentTarget.value)}
                placeholder="NZL1.…"
                class="bg-primary border border-neutral-700 rounded-md px-3 py-2 font-mono text-[13px]"
            />
            <div class="flex items-center gap-3">
                <Button disabled={!text().trim()} onClick={follow}>
                    Suivre
                </Button>
                <Show when={error()}>
                    <span class="text-red-400 text-[13px]">{error()}</span>
                </Show>
            </div>
            <Show when={!isDesktop}>
                <span class="text-neutral-500 text-[13px]">
                    Ses parties ne se liront que dans l'app desktop, avec le
                    client LoL ouvert.
                </span>
            </Show>
        </div>
    );
}
