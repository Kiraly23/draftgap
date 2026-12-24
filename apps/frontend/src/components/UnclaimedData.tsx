import { Show } from "solid-js";
import { usePersonal } from "../contexts/PersonalContext";
import { Button } from "./common/Button";

const count = (n: number, one: string, many = `${one}s`) =>
    n ? [`${n} ${n > 1 ? many : one}`] : [];

/** Asks whose the data saved before accounts were told apart is. */
export function UnclaimedData() {
    const personal = usePersonal();
    return (
        <Show when={personal.unclaimed()}>
            {(found) => (
                <div
                    role="status"
                    class="flex max-w-3xl flex-col gap-3 rounded-md border border-neutral-700 p-4 font-body text-[13px]"
                >
                    <p>
                        Des données d'avant la séparation des comptes ne sont
                        rattachées à aucun compte :{" "}
                        {[
                            ...count(found().favourites, "favori"),
                            ...count(
                                found().focuses,
                                "champion en focus",
                                "champions en focus",
                            ),
                            ...count(found().pools, "pool"),
                            ...count(
                                found().wishes,
                                "réglage de pool conseillé",
                                "réglages de pool conseillé",
                            ),
                        ].join(", ")}
                        . Elles ne servent à aucun conseil pour l'instant.
                        Sont-elles au compte connecté ?
                    </p>
                    <div class="flex gap-2">
                        <Button onClick={() => personal.claim(true)}>
                            Oui, les reprendre
                        </Button>
                        <Button
                            variant="secondary"
                            onClick={() => personal.claim(false)}
                        >
                            Non, pas à ce compte
                        </Button>
                    </div>
                </div>
            )}
        </Show>
    );
}
