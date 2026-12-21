import { Icon } from "solid-heroicons";
import { questionMarkCircle } from "solid-heroicons/solid-mini";
import { For, Show } from "solid-js";
import { ButtonGroup, ButtonGroupOption } from "../common/ButtonGroup";
import { Switch } from "../common/Switch";
import {
    RiskLevel,
    displayNameByRiskLevel,
} from "@draftgap/core/src/risk/risk-level";
import {
    EloBracket,
    displayNameByEloBracket,
} from "@draftgap/core/src/models/rank/elo-bracket";
import { useUser } from "../../contexts/UserContext";
import { useMedia } from "../../hooks/useMedia";
import {
    DraftTablePlacement,
    StatsSite,
} from "@draftgap/core/src/models/user/Config";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "../common/Dialog";
import { FAQDialog } from "./FAQDialog";
import { PersonalStatsSettings } from "./PersonalStatsSettings";

export default function SettingsDialog() {
    const { isDesktop } = useMedia();
    const { config, setConfig } = useUser();

    const pickrateHalfOptions: ButtonGroupOption<number>[] = [
        { value: 0, label: "Off" },
        { value: 0.01, label: "Light" },
        { value: 0.02, label: "Medium" },
        { value: 0.04, label: "Strong" },
    ];

    const riskLevelOptions: ButtonGroupOption<RiskLevel>[] = RiskLevel.map(
        (level) => ({
            value: level,
            label: displayNameByRiskLevel[level],
        }),
    );

    const eloBracketOptions: ButtonGroupOption<EloBracket>[] = EloBracket.map(
        (bracket) => ({
            value: bracket,
            label: displayNameByEloBracket[bracket],
        }),
    );

    const draftTablePlacementOptions = [
        {
            value: DraftTablePlacement.Bottom,
            label: "Bottom",
        },
        {
            value: DraftTablePlacement.InPlace,
            label: "In Place",
        },
        {
            value: DraftTablePlacement.Hidden,
            label: "Hidden",
        },
    ];

    const weightOptions = [
        { value: 0.25, label: "25%" },
        { value: 0.5, label: "50%" },
        { value: 0.75, label: "75%" },
        { value: 1, label: "100%" },
    ];

    const weightBlocks = [
        { key: "champion" as const, label: "Champions" },
        { key: "duo" as const, label: "Duos" },
        { key: "matchup" as const, label: "Matchups" },
    ];

    const recorderOptions = [
        { value: "off", label: "Non" },
        { value: "builtin", label: "DraftGap" },
        { value: "obs", label: "OBS" },
    ] as const;

    const statsSiteOptions = [
        {
            value: "lolalytics",
            label: "lolalytics",
        },
        {
            value: "u.gg",
            label: "u.gg",
        },
        {
            value: "op.gg",
            label: "op.gg",
        },
    ] as const;

    return (
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Réglages</DialogTitle>
            </DialogHeader>
            <div>
                <h3 class="text-[16px] font-semibold">Draft</h3>
                <div class="flex space-x-16 items-center justify-between mt-2">
                    <span class="text-[13px] font-medium">
                        Ignore individual champion winrates
                    </span>
                    <Switch
                        checked={config.ignoreChampionWinrates}
                        onChange={() =>
                            setConfig({
                                ignoreChampionWinrates:
                                    !config.ignoreChampionWinrates,
                            })
                        }
                    />
                </div>
                <div class="flex items-center mt-1 mb-1 gap-1">
                    <span class="block text-[13px] font-medium">
                        Risk level
                    </span>
                    <Dialog>
                        <DialogTrigger>
                            <Icon
                                path={questionMarkCircle}
                                class="w-5 inline text-neutral-400 -mt-1"
                            />
                        </DialogTrigger>
                        <FAQDialog />
                    </Dialog>
                </div>
                <ButtonGroup
                    options={riskLevelOptions}
                    selected={config.riskLevel}
                    size="sm"
                    onChange={(value: RiskLevel) =>
                        setConfig({
                            riskLevel: value,
                        })
                    }
                />
                <div class="flex flex-col gap-1 mt-2">
                    <span class="block text-[13px] font-medium">Elo</span>
                    <ButtonGroup
                        options={eloBracketOptions}
                        selected={config.eloBracket}
                        size="sm"
                        onChange={(value: EloBracket) =>
                            setConfig({
                                eloBracket: value,
                            })
                        }
                    />
                </div>
            </div>

            <div>
                <h3 class="text-[16px] font-semibold">Précision</h3>

                <div class="flex space-x-8 items-center justify-between mt-2">
                    <div>
                        <span class="text-[13px] font-medium">
                            Account for flex picks
                        </span>
                        <p class="text-neutral-500 font-body text-[13px]">
                            Averages the analysis over the roles a champion is
                            actually played in, instead of assuming the most
                            common one.
                        </p>
                    </div>
                    <Switch
                        checked={config.marginalizeRoles}
                        onChange={() =>
                            setConfig({
                                marginalizeRoles: !config.marginalizeRoles,
                            })
                        }
                    />
                </div>

                <div class="flex space-x-8 items-center justify-between mt-2">
                    <div>
                        <span class="text-[13px] font-medium">
                            Show uncertainty
                        </span>
                        <p class="text-neutral-500 font-body text-[13px]">
                            Shows the sampling noise on each winrate and flags
                            the suggestions that cannot be told apart.
                        </p>
                    </div>
                    <Switch
                        checked={config.showUncertainty}
                        onChange={() =>
                            setConfig({
                                showUncertainty: !config.showUncertainty,
                            })
                        }
                    />
                </div>

                <div class="flex space-x-8 items-center justify-between mt-2">
                    <div>
                        <span class="text-[13px] font-medium">
                            Anticipate enemy picks
                        </span>
                        <p class="text-neutral-500 font-body text-[13px]">
                            Adds a column scoring each pick after the enemy
                            answers with one of their best remaining champions.
                            Costs a little speed.
                        </p>
                    </div>
                    <Switch
                        checked={config.anticipateEnemyPicks}
                        onChange={() =>
                            setConfig({
                                anticipateEnemyPicks:
                                    !config.anticipateEnemyPicks,
                            })
                        }
                    />
                </div>

                <div class="flex flex-col gap-1 mt-3">
                    <span class="block text-[13px] font-medium">
                        Pickrate weight
                    </span>
                    <p class="text-neutral-500 font-body mb-1 text-[13px]">
                        A pick almost nobody makes in a role wins with the few
                        who chose it on purpose. This keeps only part of its
                        champion advantage for your team: half of it at 1%, 2%
                        or 4% pickrate, nearly all of it for a pick everyone
                        makes. A judgement call, not a measurement: the data
                        cannot tell a strong pick from its specialists.
                    </p>
                    <ButtonGroup
                        options={pickrateHalfOptions}
                        selected={config.pickrateHalf}
                        size="sm"
                        onChange={(value: number) =>
                            setConfig({ pickrateHalf: value })
                        }
                    />
                </div>

                <div class="flex flex-col gap-1 mt-3">
                    <span class="block text-[13px] font-medium">
                        Term weights
                    </span>
                    <p class="text-neutral-500 font-body mb-1 text-[13px]">
                        Each kind of effect is summed as if its terms were
                        independent, which overstates it when they overlap.
                        Lower a block to damp it. Run the backtest to fit these
                        rather than guessing — it prints the three values to
                        copy in.
                    </p>
                    <For each={weightBlocks}>
                        {(block) => (
                            <div class="flex items-center gap-2 mt-1">
                                <span class="text-neutral-400 w-28 text-[13px]">
                                    {block.label}
                                </span>
                                <ButtonGroup
                                    options={weightOptions}
                                    selected={config.weights[block.key]}
                                    size="sm"
                                    onChange={(value: number) =>
                                        setConfig({
                                            weights: {
                                                ...config.weights,
                                                [block.key]: value,
                                            },
                                        })
                                    }
                                />
                            </div>
                        )}
                    </For>
                </div>
            </div>

            <PersonalStatsSettings />
            <div>
                <h3 class="text-[16px] font-semibold">UI</h3>
                <div class="flex space-x-8 items-center justify-between mt-2">
                    <span class="text-[13px] font-medium">
                        Place favourites at top of suggestions
                    </span>
                    <Switch
                        checked={config.showFavouritesAtTop}
                        onChange={() =>
                            setConfig({
                                showFavouritesAtTop:
                                    !config.showFavouritesAtTop,
                            })
                        }
                    />
                </div>

                <Show when={isDesktop}>
                    <div class="flex flex-col gap-1 mt-2">
                        <span class="text-[13px] font-medium">
                            Place banned champion suggestions at
                        </span>
                        <ButtonGroup
                            options={draftTablePlacementOptions}
                            selected={config.banPlacement}
                            size="sm"
                            onChange={(v) =>
                                setConfig({
                                    banPlacement: v,
                                })
                            }
                        />
                    </div>
                    <div class="flex flex-col gap-1 mt-2">
                        <span class="text-[13px] font-medium">
                            Place unowned champion suggestions at
                        </span>
                        <ButtonGroup
                            options={[
                                {
                                    value: DraftTablePlacement.Bottom,
                                    label: "Bottom",
                                },
                                {
                                    value: DraftTablePlacement.InPlace,
                                    label: "In Place",
                                },
                                {
                                    value: DraftTablePlacement.Hidden,
                                    label: "Hidden",
                                },
                            ]}
                            size="sm"
                            selected={config.unownedPlacement}
                            onChange={(v) =>
                                setConfig({
                                    unownedPlacement: v,
                                })
                            }
                        />
                    </div>
                </Show>

                <div class="flex space-x-8 items-center justify-between mt-2">
                    <span class="text-[13px] font-medium">
                        Show advanced winrates
                    </span>
                    <Switch
                        checked={config.showAdvancedWinrates}
                        onChange={() =>
                            setConfig({
                                showAdvancedWinrates:
                                    !config.showAdvancedWinrates,
                            })
                        }
                    />
                </div>
            </div>

            <Show when={isDesktop}>
                <div>
                    <h3 class="text-[16px] font-semibold">Client LoL</h3>
                    <div class="flex space-x-16 items-center justify-between mt-2">
                        <span class="text-[13px] font-medium">
                            Disable league client integration
                        </span>
                        <Switch
                            checked={config.disableLeagueClientIntegration}
                            onChange={() =>
                                setConfig({
                                    disableLeagueClientIntegration:
                                        !config.disableLeagueClientIntegration,
                                })
                            }
                        />
                    </div>
                </div>
            </Show>

            <Show when={isDesktop}>
                <div>
                    <h3 class="text-[16px] font-semibold">
                        Enregistrements de parties
                    </h3>
                    <p class="text-[12px] text-ink-3 mt-1">
                        Les dossiers où Outplayed (ou un autre outil) range tes
                        parties, pour revoir une mort depuis l'analyse d'une
                        partie. Celui de ton duo peut être un dossier Google
                        Drive partagé.
                    </p>
                    <div class="flex flex-col gap-1 mt-2">
                        <span class="text-[13px] font-medium">
                            Enregistrer chaque partie
                        </span>
                        <ButtonGroup
                            options={recorderOptions}
                            selected={config.recorder ?? "off"}
                            size="sm"
                            onChange={(value: "off" | "builtin" | "obs") =>
                                setConfig({
                                    recorder:
                                        value === "off" ? undefined : value,
                                })
                            }
                        />
                    </div>
                    <Show when={config.recorder === "builtin"}>
                        <p class="text-[12px] text-ink-3 mt-1">
                            DraftGap filme ton écran principal pendant chaque
                            partie, sans le son, dans « Tes vidéos ». Compte 1 à
                            2 Go par partie.
                        </p>
                    </Show>
                    <Show when={config.recorder === "obs"}>
                        <p class="text-[12px] text-ink-3 mt-1">
                            Dans OBS : Outils › Paramètres du serveur WebSocket,
                            active le serveur. Le port et le mot de passe sont
                            sur la même fenêtre.
                        </p>
                        <div class="flex gap-2 mt-2">
                            <label class="flex flex-col gap-1 w-24">
                                <span class="text-[13px] font-medium">
                                    Port
                                </span>
                                <input
                                    class="rounded-md border border-line bg-surface px-2 py-1 text-[13px]"
                                    inputmode="numeric"
                                    placeholder="4455"
                                    value={config.obsPort ?? ""}
                                    onChange={(e) =>
                                        setConfig({
                                            obsPort:
                                                Number(e.currentTarget.value) ||
                                                undefined,
                                        })
                                    }
                                />
                            </label>
                            <label class="flex flex-1 flex-col gap-1">
                                <span class="text-[13px] font-medium">
                                    Mot de passe du serveur
                                </span>
                                <input
                                    type="password"
                                    class="rounded-md border border-line bg-surface px-2 py-1 text-[13px]"
                                    value={config.obsPassword ?? ""}
                                    onChange={(e) =>
                                        setConfig({
                                            obsPassword: e.currentTarget.value,
                                        })
                                    }
                                />
                            </label>
                        </div>
                    </Show>
                    <label class="flex flex-col gap-1 mt-2">
                        <span class="text-[13px] font-medium">Tes vidéos</span>
                        <input
                            class="rounded-md border border-line bg-surface px-2 py-1 text-[13px]"
                            placeholder={"D:\\Outplayed"}
                            value={config.videoFolder ?? ""}
                            onChange={(e) =>
                                setConfig({
                                    videoFolder: e.currentTarget.value.trim(),
                                })
                            }
                        />
                    </label>
                    <label class="flex flex-col gap-1 mt-2">
                        <span class="text-[13px] font-medium">
                            Vidéos de ton duo
                        </span>
                        <input
                            class="rounded-md border border-line bg-surface px-2 py-1 text-[13px]"
                            placeholder={"G:\\Mon Drive\\Duo\\G Smite trop tôt"}
                            value={config.duoVideoFolder ?? ""}
                            onChange={(e) =>
                                setConfig({
                                    duoVideoFolder:
                                        e.currentTarget.value.trim(),
                                })
                            }
                        />
                    </label>
                </div>
            </Show>

            <div>
                <h3 class="text-[16px] font-semibold">Divers</h3>
                <div class="flex flex-col gap-1 mt-2">
                    <span class="text-[13px] font-medium">
                        Favourite builds site
                    </span>
                    <ButtonGroup
                        options={statsSiteOptions}
                        selected={config.defaultStatsSite}
                        size="sm"
                        onChange={(value: StatsSite) =>
                            setConfig({
                                defaultStatsSite: value,
                            })
                        }
                    />
                </div>
            </div>
        </DialogContent>
    );
}
