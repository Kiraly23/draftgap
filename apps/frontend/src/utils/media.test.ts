/// <reference types="bun" />
import { expect, it } from "bun:test";
import { mediaEvent } from "./media";

it("ends on the event, on an error, or when nothing comes", async () => {
    const video = new EventTarget();
    const seeked = mediaEvent(video, "seeked");
    video.dispatchEvent(new Event("seeked"));
    await seeked;

    const broken = mediaEvent(video, "seeked");
    video.dispatchEvent(new Event("error"));
    await expect(broken).rejects.toThrow("could not be read");

    await expect(mediaEvent(video, "seeked", 5)).rejects.toThrow("seeked");
});
