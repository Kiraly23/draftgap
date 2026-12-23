import { createEffect, createMemo, createSignal, For, on } from "solid-js";
import { Role, ROLES, displayNameByRole } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { useFocus } from "../../../contexts/FocusContext";
import { championName } from "../../../utils/i18n";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { Button } from "../../common/Button";
import { cn } from "../../../utils/style";
import { FocusPool } from "./FocusPool";

function toDateInput(time: number) {
    const date = new Date(time);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight, so a focus started "today" includes this morning's games. */
function fromDateInput(value: string) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day).getTime();
}

export function FocusSetup() {
    const { dataset, dataset30Days } = useDataset();
    const { config } = useUser();
    const { startFocus } = useFocus();

    const champions = createMemo(() =>
        Object.values(dataset()!.championData)
            .map((c) => ({ key: c.key, name: championName(c, config) }))
            .sort((a, b) => a.name.localeCompare(b.name)),
    );

    const [name, setName] = createSignal("");
    const [role, setRole] = createSignal<Role>(Role.Top);
    const [since, setSince] = createSignal(toDateInput(Date.now()));
    const [target, setTarget] = createSignal(65);

    const selected = () => {
        const query = name().trim().toLowerCase();
        return champions().find((c) => c.name.toLowerCase() === query);
    };

    // Most champions are learned in the role they are mostly played in
    createEffect(
        on(selected, (champion) => {
            if (!champion) return;
            const stats =
                dataset30Days()?.championData[champion.key]?.statsByRole;
            if (!stats) return;
            const main = ROLES.reduce((best, r) =>
                (stats[r]?.games ?? 0) > (stats[best]?.games ?? 0) ? r : best,
            );
            setRole(main);
        }),
    );

    return (
        <form
            class="max-w-xl flex flex-col gap-5 font-body"
            onSubmit={(e) => {
                e.preventDefault();
                const champion = selected();
                if (!champion) return;
                startFocus(champion.key, role(), {
                    startedAt: fromDateInput(since()),
                    targetGames: target(),
                });
            }}
        >
            <div>
                <h2 class="text-[15px] font-semibold">Champion focus</h2>
                <p class="text-neutral-400 mt-1">
                    Le champion que tu apprends. Il a sa vue à lui pendant la
                    draft, et un taux de maîtrise calculé sur tes parties depuis
                    le début du focus plutôt que sur tes points Riot. Avec «
                    Suivre mon pick », le champion que tu prends en champion
                    select devient le focus tout seul.
                </p>
            </div>

            <FocusPool />

            <label class="flex flex-col gap-1">
                <span class="text-neutral-400 text-[13px]">Champion</span>
                <input
                    list="focus-champions"
                    value={name()}
                    onInput={(e) => setName(e.currentTarget.value)}
                    placeholder="Aatrox"
                    class="bg-primary border border-neutral-700 rounded-md px-3 py-2 text-[14px]"
                />
                <datalist id="focus-champions">
                    <For each={champions()}>
                        {(c) => <option value={c.name} />}
                    </For>
                </datalist>
            </label>

            <div class="flex flex-col gap-1">
                <span class="text-neutral-400 text-[13px]">Rôle</span>
                <div class="flex gap-2">
                    <For each={ROLES}>
                        {(r) => (
                            <button
                                type="button"
                                title={displayNameByRole[r]}
                                onClick={() => setRole(r)}
                                class={cn(
                                    "p-2 rounded-md border transition",
                                    role() === r
                                        ? "border-neutral-300 bg-neutral-800"
                                        : "border-neutral-700 opacity-60 hover:opacity-100",
                                )}
                            >
                                <RoleIcon role={r} class="h-7" />
                            </button>
                        )}
                    </For>
                </div>
            </div>

            <div class="flex gap-4">
                <label class="flex flex-col gap-1">
                    <span class="text-neutral-400 text-[13px]">
                        Compter depuis le
                    </span>
                    <input
                        type="date"
                        required
                        value={since()}
                        max={toDateInput(Date.now())}
                        onInput={(e) => setSince(e.currentTarget.value)}
                        class="bg-primary border border-neutral-700 rounded-md px-3 py-2"
                    />
                </label>
                <label class="flex flex-col gap-1">
                    <span class="text-neutral-400 text-[13px]">
                        Objectif (parties)
                    </span>
                    <input
                        type="number"
                        min={10}
                        max={500}
                        value={target()}
                        onInput={(e) =>
                            setTarget(
                                Math.max(
                                    1,
                                    Number(e.currentTarget.value) || 65,
                                ),
                            )
                        }
                        class="bg-primary border border-neutral-700 rounded-md px-3 py-2 w-32"
                    />
                </label>
            </div>
            <p class="text-neutral-400 -mt-3 text-[13px]">
                65 parties, c'est à peu près la maîtrise 10 en gagnant une
                partie sur deux.
            </p>

            <div>
                <Button type="submit" disabled={!selected()}>
                    Commencer le focus
                </Button>
            </div>
        </form>
    );
}
