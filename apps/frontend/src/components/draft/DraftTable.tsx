import {
    CellContext,
    ColumnDef,
    createSolidTable,
    getCoreRowModel,
    getSortedRowModel,
    Row,
    SortingState,
} from "@tanstack/solid-table";
import { useDraft } from "../../contexts/DraftContext";
import { displayNameByRole, Role } from "@draftgap/core/src/models/Role";
import { Suggestion } from "@draftgap/core/src/draft/suggestions";
import { Table } from "../common/Table";
import ChampionCell from "../common/ChampionCell";
import { DuoPairHint } from "./DuoPairHint";
import { BanSuggestions } from "./BanSuggestions";
import { PickOrderHint } from "./PickOrderHint";
import { RoleCell } from "../common/RoleCell";
import {
    batch,
    createEffect,
    createMemo,
    createSignal,
    Match,
    onCleanup,
    onMount,
    Show,
    Switch,
} from "solid-js";
import { cn } from "../../utils/style";
import { Icon } from "solid-heroicons";
import { star } from "solid-heroicons/solid";
import { star as starOutline } from "solid-heroicons/outline";
import { RatingText } from "../common/RatingText";
import { createMustSelectToast } from "../../utils/toast";
import { useUser } from "../../contexts/UserContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { informationCircle } from "solid-heroicons/solid-mini";
import { Dialog } from "../common/Dialog";
import { ChampionDraftAnalysisDialog } from "../dialogs/ChampionDraftAnalysisDialog";
import { Team } from "@draftgap/core/src/models/Team";
import { championName } from "../../utils/i18n";
import {
    ratingToWinrate,
    winrateToRating,
} from "@draftgap/core/src/rating/ratings";
import {
    suggestionReasons,
    type SuggestionReasonLine,
} from "./SuggestionReasons";
import {
    championTerm,
    explainSuggestion,
    thinnestPairingSample,
} from "@draftgap/core/src/draft/explain";
import { ratingToTier } from "@draftgap/core/src/draft/tier";
import { formatRating } from "../../utils/rating";
import { tooltip } from "../../directives/tooltip";
import { useNuzlocke } from "../../contexts/NuzlockeContext";
import { useDuo } from "../../contexts/DuoContext";
// eslint-disable-next-line
tooltip;

/** Sample sizes run from a handful to hundreds of thousands, so they are
 * shortened to stay readable in a column. */
function formatGames(games: number) {
    if (games >= 1000) return `${Math.round(games / 1000)}k`;
    return String(Math.round(games));
}

export default function DraftTable() {
    const { dataset } = useDataset();
    const { selection, pickChampion, select, bans, ownedChampions } =
        useDraft();
    const {
        search,
        roleFilter,
        setRoleFilter,
        favouriteFilter,
        setFavouriteFilter,
        myRole,
    } = useDraftFilters();
    const duo = useDuo();
    const { allySuggestions, opponentSuggestions } = useDraftSuggestions();
    const { isFavourite, setFavourite, config, championMastery } = useUser();
    const nuzlocke = useNuzlocke();

    /**
     * A Nuzlocke run limits a pick to the living champions of its box: yours
     * for your slot, a followed premade's for theirs.
     */
    const boxFilter = () =>
        nuzlocke.boxFilterFor(selection.team, selection.index);

    const suggestions = () =>
        selection.team === "opponent"
            ? opponentSuggestions()
            : allySuggestions();

    const ownsChampion = (championKey: string) =>
        // If we don't have owned champions, we are not logged in, so we own all champions.
        ownedChampions().size === 0 || ownedChampions().has(championKey);

    const filteredSuggestions = () => {
        let filtered = suggestions();
        if (!dataset()) {
            return filtered;
        }

        if (search()) {
            const str = search()
                .replaceAll(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "")
                .toLowerCase();
            filtered = filtered.filter((s) => {
                const champion = dataset()!.championData[s.championKey];
                return (
                    champion.name
                        .replaceAll(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "")
                        .toLowerCase()
                        .includes(str) ||
                    championName(champion, config)
                        .replaceAll(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "")
                        .toLowerCase()
                        .includes(str)
                );
            });
        }

        const box = boxFilter();
        // A box by role has its own roles, which a role filter left on another
        // one would empty
        const roleOutsideBox =
            box?.mode === "lane" && !box.roles.includes(roleFilter()!);
        if (roleFilter() !== undefined && !roleOutsideBox) {
            filtered = filtered.filter((s) => s.role === roleFilter());
        }

        if (box) {
            filtered = filtered.filter((s) =>
                box.alive.has(
                    box.mode === "hardcore"
                        ? s.championKey
                        : `${s.championKey}:${s.role}`,
                ),
            );
        }

        if (favouriteFilter()) {
            filtered = filtered.filter((s) =>
                isFavourite(s.championKey, s.role),
            );
        }

        if (config.showFavouritesAtTop) {
            // Sort is normally in place, but then tanstack table does not see the update.
            filtered = [...filtered].sort((a, b) => {
                const aFav = isFavourite(a.championKey, a.role);
                const bFav = isFavourite(b.championKey, b.role);
                if (aFav && !bFav) {
                    return -1;
                } else if (!aFav && bFav) {
                    return 1;
                } else {
                    return 0;
                }
            });
        }

        if (config.banPlacement === "hidden") {
            filtered = filtered.filter((s) => !bans.includes(s.championKey));
        } else if (config.banPlacement === "bottom") {
            filtered = [...filtered].sort((a, b) => {
                const aBanned = bans.includes(a.championKey);
                const bBanned = bans.includes(b.championKey);
                if (aBanned && !bBanned) {
                    return 1;
                } else if (!aBanned && bBanned) {
                    return -1;
                } else {
                    return 0;
                }
            });
        }

        if (config.unownedPlacement === "hidden") {
            filtered = filtered.filter((s) => ownsChampion(s.championKey));
        } else if (config.unownedPlacement === "bottom") {
            filtered = [...filtered].sort((a, b) => {
                const aUnowned = !ownsChampion(a.championKey);
                const bUnowned = !ownsChampion(b.championKey);
                if (aUnowned && !bUnowned) {
                    return 1;
                } else if (!aUnowned && bUnowned) {
                    return -1;
                } else {
                    return 0;
                }
            });
        }

        return filtered;
    };

    /**
     * The rows the tie marks and the recommended pick weigh against each
     * other. The table shows every role, but comparing a jungler with an ADC
     * says nothing: without a role filter, your team's slot is weighed in the
     * role you play in this draft (your position, else the duo's, else your
     * preference). Once that role is filled, nothing is recommended until a
     * filter names the role to look at. The enemy's slot keeps every role:
     * it is a forecast of what they may pick, not a choice of yours.
     */
    const comparedSuggestions = createMemo(() => {
        const suggestions = filteredSuggestions();
        if (roleFilter() !== undefined || selection.team !== "ally") {
            return suggestions;
        }
        const role = myRole(duo.setup()?.myRole);
        return suggestions.filter((s) => s.role === role);
    });

    // The top suggestions are usually separated by less than their own sampling
    // noise, so the ranking between them is not meaningful. Mark the ones that
    // cannot be told apart from the best available pick (2 combined standard
    // deviations) instead of pretending the order settles it.
    const tiedWithBest = createMemo(() => {
        const tied = new Set<string>();
        const suggestions = comparedSuggestions();
        // A fact about the data, computed even with the ± hidden: without
        // it every suggestion would count as tied with the best
        if (suggestions.length === 0) return tied;

        const best = suggestions.reduce((a, b) =>
            b.draftResult.winrate > a.draftResult.winrate ? b : a,
        );

        for (const suggestion of suggestions) {
            const combinedStdError = Math.sqrt(
                best.draftResult.winrateStdError ** 2 +
                    suggestion.draftResult.winrateStdError ** 2,
            );
            const gap =
                best.draftResult.winrate - suggestion.draftResult.winrate;
            if (gap < 2 * combinedStdError) {
                tied.add(`${suggestion.championKey}:${suggestion.role}`);
            }
        }

        return tied;
    });

    /**
     * One pick, named. When a crowd of suggestions is statistically tied, the
     * ranking between them is noise — but a draft still needs a decision, so
     * the tie is broken on criteria that are real rather than on the point
     * estimate:
     *
     * 1. a champion you starred, since you know your pool better than the data
     * 2. a champion you have actually played, by mastery points — that survives
     *    a small sample where a personal winrate would be pure noise
     * 3. otherwise the highest floor (winrate minus one standard deviation) —
     *    of two equal expectations, the one resting on more data is the safer
     *    bet, and unlike the headline number it is not a coin toss
     *
     * With your own results turned on, they are already folded into the
     * winrate and its error, so this picks what works for you automatically.
     */
    const recommendedPick = createMemo(() => {
        const suggestions = comparedSuggestions();
        if (suggestions.length === 0) return undefined;

        const tied = tiedWithBest();
        const contenders = tied.size
            ? suggestions.filter((s) => tied.has(`${s.championKey}:${s.role}`))
            : suggestions;
        if (contenders.length === 0) return undefined;

        const floor = (s: Suggestion) =>
            s.draftResult.winrate - s.draftResult.winrateStdError;
        const mastery = (s: Suggestion) =>
            championMastery()[s.championKey] ?? 0;
        const bestBy = (pool: Suggestion[], score: (s: Suggestion) => number) =>
            pool.reduce((a, b) => (score(b) > score(a) ? b : a));

        const favourites = contenders.filter((s) =>
            isFavourite(s.championKey, s.role),
        );
        if (favourites.length) {
            return {
                suggestion: bestBy(favourites, floor),
                reason: "favourite" as const,
                contenderCount: contenders.length,
            };
        }

        const hasMastery = contenders.some((s) => mastery(s) > 0);
        if (config.tieBreak !== "solid" && hasMastery) {
            // Narrow to the most (or least) played, then let the floor settle
            // whatever remains — several champions are often at zero mastery.
            const target =
                config.tieBreak === "familiar"
                    ? Math.max(...contenders.map(mastery))
                    : Math.min(...contenders.map(mastery));
            const shortlist = contenders.filter((s) => mastery(s) === target);

            return {
                suggestion: bestBy(shortlist, floor),
                reason: config.tieBreak,
                masteryPoints: target,
                contenderCount: contenders.length,
            };
        }

        return {
            suggestion: bestBy(contenders, floor),
            reason: "solid" as const,
            contenderCount: contenders.length,
        };
    });

    const isRecommended = (suggestion: Suggestion) => {
        const recommended = recommendedPick()?.suggestion;
        return (
            recommended?.championKey === suggestion.championKey &&
            recommended?.role === suggestion.role
        );
    };

    /**
     * Resolved here rather than inside the tooltip: the directive evaluates its
     * content lazily, in a mouseenter handler with no owner, where a context
     * lookup throws. Reading signals there is fine; looking up a context is not.
     */
    const reasonLinesFor = (suggestion: Suggestion): SuggestionReasonLine[] => {
        const championData = dataset()?.championData;
        if (!championData) return [];

        const nameOf = (championKey: string) => {
            const champion = championData[championKey];
            return champion ? championName(champion, config) : championKey;
        };

        return explainSuggestion(suggestion, { limit: 4 }).map((reason) => {
            const label =
                reason.kind === "champion"
                    ? "Force propre"
                    : `${
                          reason.kind === "duo"
                              ? "Avec"
                              : reason.rating >= 0
                                ? "Bat"
                                : "Perd contre"
                      } ${nameOf(reason.otherChampionKey)} ${
                          displayNameByRole[reason.otherRole]
                      }`;

            return {
                label,
                points: (ratingToWinrate(reason.rating) - 0.5) * 100,
            };
        });
    };

    // Past a handful, a mark on most rows singles nothing out: the count in
    // the line above says it
    const MAX_MARKED_TIES = 8;
    const isTiedWithBest = (suggestion: Suggestion) =>
        tiedWithBest().size <= MAX_MARKED_TIES &&
        tiedWithBest().has(`${suggestion.championKey}:${suggestion.role}`);

    const [analysisPick, _setAnalysisPick] = createSignal<{
        team: Team;
        championKey: string;
    }>();
    const [showAnalysisPick, setShowAnalysisPick] = createSignal(false);
    const [savedRoleFilter, setSavedRoleFilter] = createSignal<Role>();

    function setAnalysisPick(
        pick:
            | { team: Team; championKey: string; role: Role | undefined }
            | undefined,
    ) {
        batch(() => {
            if (!pick) {
                pickChampion(
                    selection.team!,
                    selection.index,
                    undefined,
                    undefined,
                    {
                        updateSelection: false,
                        resetFilters: false,
                        reportEvent: false,
                        updateView: false,
                    },
                );
                setRoleFilter(savedRoleFilter());
                setSavedRoleFilter(undefined);
                setShowAnalysisPick(false);
                return;
            }
            if (pick.role !== undefined) {
                setSavedRoleFilter(roleFilter());
                pickChampion(
                    selection.team!,
                    selection.index,
                    pick.championKey,
                    pick.role,
                    {
                        updateSelection: false,
                        resetFilters: false,
                        reportEvent: false,
                        updateView: false,
                    },
                );
            }
            _setAnalysisPick(pick);
            setShowAnalysisPick(true);
        });
    }

    /**
     * What the table no longer shows in columns, under the winrate's terms:
     * the champion's tier, how many games back the estimate, its margin.
     */
    // The bans, the pick order and the reason behind the pick stay one click
    // away: the line above the table names the pick and nothing else
    const [showAdvice, setShowAdvice] = createSignal(
        localStorage.getItem("draftgap-advice-open") === "1",
    );
    createEffect(() =>
        localStorage.setItem("draftgap-advice-open", showAdvice() ? "1" : "0"),
    );

    const notesFor = (suggestion: Suggestion) => {
        const notes: string[] = [];
        const rating = championTerm(suggestion)?.rating;
        if (rating !== undefined && Number.isFinite(rating))
            notes.push(
                `Tier ${ratingToTier(rating)} : ${formatRating(rating)} % pour le champion seul`,
            );
        const patchGames =
            dataset()!.championData[suggestion.championKey]?.statsByRole[
                suggestion.role
            ]?.games ?? 0;
        const pairing = thinnestPairingSample(suggestion);
        notes.push(
            `${formatGames(patchGames)} parties sur ce patch${
                pairing
                    ? `, ${formatGames(pairing.games)} pour l'appariement le plus mince`
                    : ""
            }`,
        );
        if (patchGames < 500)
            notes.push("Patch récent : l'estimation s'appuie sur 30 jours");
        const stdError = suggestion.draftResult.winrateStdError;
        if (stdError !== undefined)
            notes.push(
                `Marge d'erreur ± ${(stdError * 100).toFixed(1).replace(".", ",")} pt`,
            );
        return notes;
    };

    const columns: () => ColumnDef<Suggestion>[] = () => [
        {
            id: "favourite",
            header: () => (
                <button
                    class="inline-flex group"
                    onClick={() => setFavouriteFilter(!favouriteFilter())}
                >
                    <Icon
                        path={star}
                        class="w-5 inline group-hover:opacity-80 transition duration-200 ease-out"
                        classList={{
                            "opacity-50": !favouriteFilter(),
                            "opacity-100!": favouriteFilter(),
                        }}
                    />
                </button>
            ),
            accessorFn: (suggestion) => suggestion,
            cell: (info) => (
                <div class="flex items-center justify-center">
                    <Show
                        when={isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        )}
                        fallback={
                            <Icon
                                path={starOutline}
                                class="w-5 opacity-0 group-hover/row:opacity-50 transition duration-200 ease-out group-hover/cell:opacity-80!"
                            />
                        }
                    >
                        <Icon
                            path={star}
                            class="w-5 opacity-50 group-hover/cell:opacity-80 transition duration-200 ease-out"
                        />
                    </Show>
                </div>
            ),

            meta: {
                headerClass: "w-1",
                onClickCell: (
                    e: MouseEvent,
                    info: CellContext<Suggestion, unknown>,
                ) => {
                    e.stopPropagation();
                    setFavourite(
                        info.row.original.championKey,
                        info.row.original.role,
                        !isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        ),
                    );
                },
            },
            enableSorting: false,
        },
        {
            header: "Rôle",
            accessorFn: (suggestion) => suggestion.role,
            cell: (info) => <RoleCell role={info.getValue<Role>()} />,
            meta: {
                headerClass: "w-1",
            },
            sortDescFirst: false,
        },
        {
            header: "Champion",
            accessorFn: (suggestion) => suggestion.championKey,
            cell: (info) => (
                <div class="flex flex-col">
                    <ChampionCell championKey={info.getValue<string>()} />
                    <DuoPairHint
                        championKey={info.getValue<string>()}
                        role={info.row.original.role}
                    />
                </div>
            ),
            sortingFn: (a, b, id) =>
                dataset()!.championData[
                    a.getValue<string>(id)
                ].name.localeCompare(
                    dataset()!.championData[b.getValue<string>(id)].name,
                ),
        },
        {
            header: "Matchup",
            accessorFn: (suggestion) => {
                const match =
                    suggestion.draftResult.matchupRating.matchupResults.find(
                        (m) =>
                            m.roleA === suggestion.role &&
                            m.roleB === suggestion.role,
                    );
                return match?.rating ?? null;
            },
            cell: (info) => (
                <Show
                    when={info.getValue<number | null>() !== null}
                    fallback={
                        <div class="flex justify-end text-neutral-500">–</div>
                    }
                >
                    <div class="flex justify-end">
                        <RatingText rating={info.getValue<number>()} />
                    </div>
                </Show>
            ),
        },
        ...(config.showAdvancedWinrates
            ? ([
                  {
                      header: "Champions",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyChampionRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
                  {
                      header: "Matchups",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.matchupRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
                  {
                      header: "Duos",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyDuoRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
              ] as ColumnDef<Suggestion>[])
            : []),
        ...(config.anticipateEnemyPicks
            ? ([
                  {
                      header: "Après réponse",
                      accessorFn: (suggestion) =>
                          suggestion.anticipatedWinrate ?? null,
                      cell: (info) => (
                          <Show
                              when={info.getValue<number | null>() !== null}
                              fallback={
                                  <div class="flex justify-end text-neutral-500">
                                      –
                                  </div>
                              }
                          >
                              <div class="flex justify-end">
                                  <RatingText
                                      rating={winrateToRating(
                                          info.getValue<number>(),
                                      )}
                                  />
                              </div>
                          </Show>
                      ),
                  },
              ] as ColumnDef<Suggestion>[])
            : []),
        {
            header: "Winrate",
            accessorFn: (suggestion) => suggestion.draftResult.totalRating,
            cell: (info) => (
                <div
                    class="flex justify-end"
                    // @ts-ignore
                    use:tooltip={{
                        content: suggestionReasons(
                            reasonLinesFor(info.row.original),
                            notesFor(info.row.original),
                        ),
                    }}
                >
                    <RatingText rating={info.getValue<number>()} />
                </div>
            ),
        },
        {
            id: "actions",
            cell: (info) => (
                <button
                    tabIndex={-1}
                    onClick={(e) => {
                        e.stopPropagation();
                        setAnalysisPick({
                            team: selection.team!,
                            championKey: info.row.original.championKey,
                            role: info.row.original.role,
                        });
                    }}
                    class="py-0.5"
                >
                    <Icon
                        path={informationCircle}
                        class="w-4 h-4 opacity-0 group-hover/row:opacity-40 hover:opacity-80! transition duration-150 ease-in-out"
                    />
                </button>
            ),
        },
    ];

    const [sorting, setSorting] = createSignal<SortingState>([]);
    const table = createSolidTable({
        get data() {
            return filteredSuggestions();
        },
        get columns() {
            return columns();
        },
        state: {
            get sorting() {
                return sorting();
            },
        },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
    });

    function pick(row: Row<Suggestion>) {
        if (!selection.team) {
            createMustSelectToast();
            return;
        }

        pickChampion(
            selection.team,
            selection.index,
            row.original.championKey,
            row.original.role,
        );

        document.getElementById("draftTableSearch")?.focus();
    }

    onMount(() => {
        const draftTable = document.getElementById("draft-table");

        const onKeyDown = (e: KeyboardEvent) => {
            const activeElement = document.activeElement;
            if (
                activeElement?.tagName === "INPUT" &&
                e.key !== "ArrowUp" &&
                e.key !== "ArrowDown"
            ) {
                return;
            }

            const selectFirstRow = () => {
                (
                    draftTable!.querySelector("tbody tr") as HTMLTableRowElement
                )?.focus();
            };

            if (e.key === "ArrowLeft" || e.key === "h") {
                e.preventDefault();
                select("ally");
            } else if (e.key === "ArrowRight" || e.key === "l") {
                e.preventDefault();
                select("opponent");
            } else if (e.key === "ArrowUp" || e.key === "k") {
                e.preventDefault();
                if (!activeElement || activeElement.tagName !== "TR") {
                    selectFirstRow();
                    return;
                }
                const previous =
                    activeElement.previousSibling as HTMLTableRowElement;
                if (previous.tagName === "TR") {
                    previous.focus();
                }
            } else if (e.key === "ArrowDown" || e.key === "j") {
                e.preventDefault();
                if (!activeElement || activeElement.tagName !== "TR") {
                    selectFirstRow();
                    return;
                }
                const next = activeElement.nextSibling as HTMLTableRowElement;
                if (next.tagName === "TR") {
                    next.focus();
                }
            }
        };
        window.addEventListener("keydown", onKeyDown);
        onCleanup(() => {
            window.removeEventListener("keydown", onKeyDown);
        });
    });

    return (
        <>
            <Show when={boxFilter()}>
                {(box) => (
                    <div class="px-4 py-1.5 text-[12px] flex items-center gap-x-2 flex-wrap">
                        <span class="font-medium text-yellow-400">
                            Nuzlocke{box().owner ? ` de ${box().owner}` : ""}
                        </span>
                        <span class="text-ink-2">
                            {box().alive.size} champion
                            {box().alive.size > 1 ? "s" : ""} vivant
                            {box().alive.size > 1 ? "s" : ""}
                            {box().mode === "hardcore"
                                ? ", tous rôles"
                                : ` en ${box()
                                      .roles.map((r) => displayNameByRole[r])
                                      .join(", ")}`}
                            , le reste est masqué
                        </span>
                        <button
                            class="text-ink-2 underline hover:text-ink"
                            onClick={() => box().showAll()}
                        >
                            tout afficher
                        </button>
                    </div>
                )}
            </Show>
            <div class="mx-3 my-2 rounded-md border border-line bg-surface text-[13px]">
                <div class="px-3 py-2 flex items-center gap-x-2">
                    <Show
                        when={recommendedPick()}
                        fallback={<span class="text-ink-3">Conseils</span>}
                    >
                        {(pick) => (
                            <>
                                <span class="text-ink-3">À prendre</span>
                                <span class="font-semibold text-ink">
                                    {championName(
                                        dataset()!.championData[
                                            pick().suggestion.championKey
                                        ],
                                        config,
                                    )}{" "}
                                    {displayNameByRole[pick().suggestion.role]}
                                </span>
                                <Show when={pick().contenderCount > 1}>
                                    <span class="text-ink-3">
                                        · {pick().contenderCount} à égalité
                                    </span>
                                </Show>
                            </>
                        )}
                    </Show>
                    <button
                        class="ml-auto text-ink-3 hover:text-ink transition-colors"
                        aria-expanded={showAdvice()}
                        onClick={() => setShowAdvice(!showAdvice())}
                    >
                        {showAdvice() ? "Masquer" : "Détails"}
                    </button>
                </div>
                <Show when={showAdvice()}>
                    <div class="px-3 pb-3 pt-1 border-t border-line flex flex-col gap-2">
                        <Show when={recommendedPick()}>
                            {(pick) => (
                                <p class="text-ink-2 pt-1">
                                    <Switch>
                                        <Match
                                            when={pick().reason === "favourite"}
                                        >
                                            le plus solide parmi tes favoris
                                        </Match>
                                        <Match
                                            when={pick().reason === "familiar"}
                                        >
                                            {pick().contenderCount} suggestions
                                            à égalité, c'est celle que tu
                                            connais le mieux
                                        </Match>
                                        <Match when={pick().reason === "learn"}>
                                            {pick().contenderCount} suggestions
                                            à égalité —{" "}
                                            {pick().masteryPoints
                                                ? "c'est la moins jouée de ton pool"
                                                : "tu ne l'as jamais jouée"}
                                            , autant l'apprendre
                                        </Match>
                                        <Match when={pick().contenderCount > 1}>
                                            {pick().contenderCount} suggestions
                                            à égalité, celle-ci tient sur les
                                            données les plus solides
                                        </Match>
                                        <Match when={true}>
                                            nettement devant les autres
                                        </Match>
                                    </Switch>
                                    <Show
                                        when={
                                            pick().contenderCount > 1 &&
                                            tiedWithBest().size <=
                                                MAX_MARKED_TIES
                                        }
                                    >
                                        <span class="text-ink-3">
                                            {" "}
                                            · les suggestions à égalité sont
                                            marquées d'un trait à gauche
                                        </span>
                                    </Show>
                                </p>
                            )}
                        </Show>
                        <BanSuggestions />
                        <PickOrderHint />
                    </div>
                </Show>
            </div>
            <Table
                table={table}
                onClickRow={pick}
                rowClassName={(r) =>
                    cn(
                        (bans.find((b) => b === r.original.championKey) ||
                            !ownsChampion(r.original.championKey)) &&
                            "opacity-30",
                        isTiedWithBest(r.original) &&
                            "shadow-[inset_3px_0_0_var(--color-ink-2)]",
                        isRecommended(r.original) &&
                            "bg-raised shadow-[inset_3px_0_0_var(--color-ink)]",
                    )
                }
                id="draft-table"
            />
            <Dialog
                open={showAnalysisPick()}
                onOpenChange={(open) => {
                    if (!open) setAnalysisPick(undefined);
                }}
            >
                <ChampionDraftAnalysisDialog
                    championKey={analysisPick()!.championKey}
                    team={analysisPick()!.team}
                    openChampionDraftAnalysisModal={(team, championKey) =>
                        setAnalysisPick({ team, championKey, role: undefined })
                    }
                />
            </Dialog>
        </>
    );
}
