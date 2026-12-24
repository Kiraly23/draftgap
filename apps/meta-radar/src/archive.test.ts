import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { archive, DEFAULTS, type Download } from "./archive";

const made: string[] = [];
const folder = async (config = {}) => {
    const path = await mkdtemp(`${tmpdir()}/archive-test-`);
    made.push(path);
    await Bun.write(
        `${path}/config.json`,
        JSON.stringify({ ...DEFAULTS, espaceLibreMinGo: 0, ...config }),
    );
    return path;
};
afterAll(() => Promise.all(made.map((path) => rm(path, { recursive: true }))));
const say =
    (text: (url: string) => string): Download =>
    async (url) =>
        new TextEncoder().encode(
            url.endsWith("versions.json") ? '["1.2.3"]' : text(url),
        );
const files = (path: string) => readdir(`${path}/objets`);

describe("archive quotidienne", () => {
    test("un contenu identique n'est gardé qu'une fois", async () => {
        const path = await folder();
        const get = say((url) => JSON.stringify(url));
        const first = await archive(path, get);
        const count = (await files(path)).length;
        expect(count).toBe(first.entries.length);
        const second = await archive(path, get);
        expect(second.entries.every((e) => e.nouveau === false)).toBe(true);
        expect((await files(path)).length).toBe(count);
        await archive(
            path,
            say((url) => JSON.stringify([url])),
        );
        expect((await files(path)).length).toBeGreaterThan(count);
    });
    test("désactivée, elle ne télécharge rien", async () => {
        const path = await folder({ actif: false });
        const run = await archive(path, () => {
            throw new Error("téléchargement");
        });
        expect(run.stop).toBe("désactivée");
        expect(await files(path)).toEqual([]);
    });
    test("s'arrête avant de remplir le disque ou de dépasser sa taille", async () => {
        const get = say((url) => JSON.stringify(url));
        const full = await folder({ espaceLibreMinGo: 50 });
        expect((await archive(full, get, 49e9)).stop).toContain("disque");
        expect(await files(full)).toEqual([]);
        const small = await folder({ tailleMaxGo: 0 });
        expect((await archive(small, get)).stop).toContain("taille");
        expect(await files(small)).toEqual([]);
    });
    test("une page d'erreur est notée, pas gardée, et n'arrête pas la suite", async () => {
        const path = await folder();
        const run = await archive(
            path,
            say((url) => (url.includes("item") ? "<html>" : '"ok"')),
        );
        expect(run.entries.some((e) => e.erreur && !e.sha256)).toBe(true);
        expect(run.entries.some((e) => e.nouveau)).toBe(true);
    });
    test("une source ajoutée et coupée n'est pas lue", async () => {
        const path = await folder({
            autres: [{ nom: "statistiques", url: "http://x/s", actif: false }],
        });
        const run = await archive(
            path,
            say((url) => JSON.stringify(url)),
        );
        expect(run.entries.map((e) => e.nom)).not.toContain("statistiques");
    });
});
