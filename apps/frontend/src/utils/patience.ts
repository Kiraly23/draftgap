/**
 * Lets a few failures in a row pass before giving up: one missed answer must
 * not end a draft or cut a recording in two. `limit` is how many may pass.
 */
export function createPatience() {
    let failures = 0;
    return {
        succeeded() {
            failures = 0;
        },
        /** True once there were too many in a row. */
        failed(limit: number) {
            failures++;
            if (failures <= limit) return false;
            failures = 0;
            return true;
        },
    };
}
