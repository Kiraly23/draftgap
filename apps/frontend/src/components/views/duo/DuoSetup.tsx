import { createSignal, For, onMount, Show } from "solid-js";
import { Role, displayNameByRole } from "@draftgap/core/src/models/Role";
import { Ally, DuoPlayer, sameRiotId } from "@draftgap/core/src/duo/duo";
import { defaultSince, useDuo } from "../../../contexts/DuoContext";
import { isPresetPartner } from "../../../contexts/duoPreset";
import { useMedia } from "../../../hooks/useMedia";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { LoadingIcon } from "../../icons/LoadingIcon";
import { Button } from "../../common/Button";
import { cn } from "../../../utils/style";
import { fromDateInput, toDateInput } from "./format";
import duoEmblem from "../../../assets/duo-emblem.png";

const ROLE_ORDER = [
    Role.Top,
    Role.Jungle,
    Role.Middle,
    Role.Bottom,
    Role.Support,
] as const;

/** Picks the duo partner among your recent allies, and both roles. */
export function DuoSetup(props: { onDone?: () => void }) {
    const duo = useDuo();
    const { isDesktop } = useMedia();
    const current = duo.setup();
    // On the partner's account the preset reads the other way round
    const onPartnerAccount = () =>
        !!duo.account() && isPresetPartner(duo.account()!.name);
    const onPresetAccount = () =>
        !!duo.account() &&
        (sameRiotId(duo.account()!.name, duo.preset.me) || onPartnerAccount());
    const presetOther = () =>
        onPartnerAccount() ? duo.preset.me : duo.preset.partner;

    const [allies, setAllies] = createSignal<Ally[]>();
    const [searching, setSearching] = createSignal(false);
    const [error, setError] = createSignal<string>();
    const [partner, setPartner] = createSignal<DuoPlayer | undefined>(
        current?.partner,
    );
    const [myRole, setMyRole] = createSignal<Role>(
        current?.myRole ??
            (onPartnerAccount() ? duo.preset.partnerRole : duo.preset.myRole),
    );
    const [partnerRole, setPartnerRole] = createSignal<Role>(
        current?.partnerRole ??
            (onPartnerAccount() ? duo.preset.myRole : duo.preset.partnerRole),
    );
    const [since, setSince] = createSignal(current?.since ?? defaultSince());

    async function search() {
        setSearching(true);
        setError(undefined);
        try {
            const found = await duo.findAllies();
            setAllies(found);
            if (!partner()) {
                setPartner(
                    found.find((a) => sameRiotId(a.name, presetOther())) ??
                        found[0],
                );
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setSearching(false);
        }
    }
    onMount(() => {
        if (isDesktop) void search();
    });

    function start() {
        const chosen = partner();
        if (!chosen) return;
        void duo.start({
            partner: { puuid: chosen.puuid, name: chosen.name },
            myRole: myRole(),
            partnerRole: partnerRole(),
            since: since(),
        });
        props.onDone?.();
    }

    return (
        <div class="relative overflow-hidden rounded-lg border border-line bg-surface p-6">
            <div class="relative flex max-w-3xl flex-col gap-8">
                <div>
                    <div class="flex items-center gap-4">
                        <img
                            src={duoEmblem}
                            alt=""
                            class="h-10 w-10 shrink-0"
                        />
                        <h2 class="font-header leading-none text-[16px] font-semibold">
                            Rush Master <span class="text-ink-2">en duo</span>
                        </h2>
                    </div>
                    <p class="mt-3 text-neutral-300 text-[14px]">
                        Choisis ton duo : la page suit vos parties ensemble,
                        classées et normales, vos rangs et vos sessions, toute
                        seule depuis le client.
                    </p>
                </div>

                <Show
                    when={isDesktop}
                    fallback={
                        <p class="text-neutral-400">
                            Le suivi lit l'historique du client League : il
                            marche dans l'application de bureau.
                        </p>
                    }
                >
                    <section class="flex flex-col gap-2 rounded-md border border-line bg-raised p-4">
                        <h3 class="font-semibold text-ink text-[13px]">
                            Duo du rush préréglé
                        </h3>
                        <p class="text-neutral-200">
                            <strong>{duo.preset.me}</strong> en{" "}
                            {displayNameByRole[duo.preset.myRole]} et{" "}
                            <strong>{duo.preset.partner}</strong> en{" "}
                            {displayNameByRole[duo.preset.partnerRole]} : il se
                            met en place tout seul sur l'un ou l'autre compte,
                            chacun de son côté, sans passer par cet écran.
                        </p>
                        <Show when={duo.account() && !onPresetAccount()}>
                            <p class="text-amber-300 text-[13px]">
                                Tu es connecté sur {duo.account()!.name} : passe
                                sur {duo.preset.me} ou {duo.preset.partner} pour
                                lancer le suivi.
                            </p>
                        </Show>
                        <Show when={duo.presetMissing()}>
                            <p class="text-amber-300 text-[13px]">
                                {presetOther()} n'est ni dans ta liste d'amis ni
                                dans tes 20 dernières parties : ajoute-le en
                                ami, ou jouez une partie ensemble.
                            </p>
                        </Show>
                        <p class="text-neutral-400 text-[13px]">
                            Pour suivre un autre duo, choisis-le plus bas.
                        </p>
                    </section>
                    <Show when={duo.account()}>
                        {(account) => (
                            <section class="flex flex-col gap-2">
                                <h3 class="font-semibold text-neutral-400 text-[13px]">
                                    Compte du rush
                                </h3>
                                <p class="text-[14px]">
                                    {account().name}
                                    <span class="ml-2 text-neutral-400 text-[13px]">
                                        le compte connecté au client
                                    </span>
                                </p>
                                <p class="text-neutral-400 text-[13px]">
                                    Le suivi ne lira que ce compte : sur un
                                    autre, ni ses parties ni son rang ne
                                    comptent.
                                </p>
                                <Show
                                    when={
                                        current?.me &&
                                        current.me.puuid !== account().puuid
                                    }
                                >
                                    <p class="text-amber-300 text-[13px]">
                                        Ce duo suivait {current!.me!.name} : en
                                        validant, il passe sur {account().name}{" "}
                                        et repart de zéro.
                                    </p>
                                </Show>
                            </section>
                        )}
                    </Show>
                    <section class="flex flex-col gap-3">
                        <h3 class="font-semibold text-neutral-400 text-[13px]">
                            Ton duo
                        </h3>
                        <Show when={searching()}>
                            <div class="flex items-center gap-3 text-neutral-400">
                                <LoadingIcon class="h-5 w-5 animate-spin" />
                                Lecture de tes dernières parties…
                            </div>
                        </Show>
                        <Show when={error()}>
                            <p class="text-red-400">{error()}</p>
                        </Show>
                        <Show when={allies()}>
                            <Show
                                when={allies()!.length}
                                fallback={
                                    <p class="text-neutral-400">
                                        Personne n'apparaît deux fois dans tes
                                        20 dernières parties. Joue une partie
                                        ensemble, puis relance la recherche.
                                    </p>
                                }
                            >
                                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <For each={allies()}>
                                        {(ally) => (
                                            <button
                                                type="button"
                                                aria-pressed={
                                                    partner()?.puuid ===
                                                    ally.puuid
                                                }
                                                onClick={() => setPartner(ally)}
                                                class={cn(
                                                    "flex items-center gap-4 rounded-lg border px-4 py-3 text-left transition",
                                                    partner()?.puuid ===
                                                        ally.puuid
                                                        ? "border-ink bg-raised"
                                                        : "border-neutral-700 bg-black/30 hover:border-neutral-500",
                                                )}
                                            >
                                                <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-800 font-header text-[15px] font-semibold">
                                                    {ally.name
                                                        .slice(0, 1)
                                                        .toUpperCase()}
                                                </span>
                                                <span class="flex min-w-0 flex-col">
                                                    <span class="truncate text-[14px]">
                                                        {
                                                            ally.name.split(
                                                                "#",
                                                            )[0]
                                                        }
                                                        <span class="text-neutral-400">
                                                            #
                                                            {ally.name.split(
                                                                "#",
                                                            )[1] ?? ""}
                                                        </span>
                                                    </span>
                                                    <span class="text-neutral-400 text-[13px]">
                                                        {ally.games
                                                            ? `${ally.games} parties ensemble sur tes 20 dernières`
                                                            : "suivi dans la Nuzlocke"}
                                                    </span>
                                                </span>
                                            </button>
                                        )}
                                    </For>
                                </div>
                            </Show>
                            <button
                                type="button"
                                class="self-start text-neutral-400 underline hover:text-neutral-200 text-[13px]"
                                onClick={() => void search()}
                            >
                                Relancer la recherche
                            </button>
                        </Show>
                    </section>

                    <section class="grid grid-cols-1 gap-6 sm:grid-cols-2">
                        <RolePicker
                            label="Mon rôle"
                            value={myRole()}
                            onChange={setMyRole}
                        />
                        <RolePicker
                            label="Son rôle"
                            value={partnerRole()}
                            onChange={setPartnerRole}
                        />
                    </section>

                    <section class="flex flex-col gap-2">
                        <h3
                            id="duo-since"
                            class="font-semibold text-neutral-400 text-[13px]"
                        >
                            Compter les parties depuis le
                        </h3>
                        <input
                            type="date"
                            aria-labelledby="duo-since"
                            class="w-48 rounded-md border border-neutral-700 bg-black/40 px-3 py-2 [color-scheme:dark] text-[14px]"
                            value={toDateInput(since())}
                            onChange={(e) => {
                                const time = fromDateInput(
                                    e.currentTarget.value,
                                );
                                if (time !== undefined) setSince(time);
                            }}
                        />
                    </section>

                    <div class="flex gap-3">
                        <Button disabled={!partner()} onClick={start}>
                            {current ? "Enregistrer" : "Lancer le suivi"}
                        </Button>
                        <Show when={current && props.onDone}>
                            <Button
                                variant="secondary"
                                onClick={() => props.onDone?.()}
                            >
                                Annuler
                            </Button>
                        </Show>
                    </div>
                </Show>
            </div>
        </div>
    );
}

function RolePicker(props: {
    label: string;
    value: Role;
    onChange: (role: Role) => void;
}) {
    return (
        <div class="flex flex-col gap-2">
            <h3 class="font-semibold text-neutral-400 text-[13px]">
                {props.label}
            </h3>
            <div class="flex gap-2">
                <For each={ROLE_ORDER}>
                    {(role) => (
                        <button
                            type="button"
                            title={displayNameByRole[role]}
                            aria-label={`${props.label} : ${displayNameByRole[role]}`}
                            aria-pressed={props.value === role}
                            onClick={() => props.onChange(role)}
                            class={cn(
                                "rounded-lg border p-2 transition",
                                props.value === role
                                    ? "border-ink bg-raised"
                                    : "border-neutral-700 opacity-70 hover:opacity-100",
                            )}
                        >
                            <RoleIcon role={role} class="h-7" />
                        </button>
                    )}
                </For>
            </div>
        </div>
    );
}
