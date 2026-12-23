/**
 * The site could not answer, which says nothing about whether it has the data.
 * What was being collected must not be published without it.
 */
export class SourceUnavailable extends Error {}

const WAITS_MS = [2_000, 5_000, 15_000, 30_000];

/**
 * Fetches and reads a page, waiting longer and longer while the site is
 * overloaded. A refusal (403) is not insisted on. A 404 is an answer: there is
 * no such data, and it throws an ordinary error.
 */
export async function fetchPage<T>(
    url: string,
    read: (text: string) => T,
    init?: RequestInit,
    waits: readonly number[] = WAITS_MS,
): Promise<T> {
    let reason = "";
    for (let attempt = 0; attempt <= waits.length; attempt++) {
        if (attempt > 0) {
            console.log(`Retrying ${url}: ${reason}`);
            await new Promise((r) => setTimeout(r, waits[attempt - 1]));
        }
        let res: Response;
        let text: string;
        try {
            res = await fetch(url, init);
            text = await res.text();
        } catch (e) {
            reason = String(e);
            continue;
        }
        if (res.status === 404) throw new Error(`No page at ${url} (404)`);
        if (res.ok) {
            try {
                return read(text);
            } catch (e) {
                // An error page served as a success
                reason = `unreadable answer (${String(e)})`;
                continue;
            }
        }
        reason = `status ${res.status}`;
        if (res.status === 403) break;
    }
    throw new SourceUnavailable(`${url}: ${reason}`);
}
