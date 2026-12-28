/** tipiX - TIme PIcture eXplorer
 *
 * Copyright (c) 2013 TIPIX <adalca@mit.edu>
 *
 * tipiX is licensed under the MIT License:
 * http://www.opensource.org/licenses/mit-license.php
 *
 * See LICENSE file for more information
 *
 * Author: Adrian V. Dalca, http://www.mit.edu/~adalca/
 */

/* global Volume */
/* exported Loader */
"use strict";

/** Own the in-flight requests and workers for one dataset. */
class Loader {
    controller = new AbortController();

    /** Release pending requests and workers when another dataset replaces this one. */
    cancel() {
        this.controller.abort();
    }

    /** Decode a local or web image and release temporary object URLs on every exit path. */
    async image(source, crossOrigin) {
        const { signal } = this.controller;
        const image = new Image();
        const local = source instanceof File;
        const url = local ? URL.createObjectURL(source) : source;
        const cancel = () => image.removeAttribute("src");

        try {
            if (crossOrigin) {
                image.crossOrigin = "anonymous";
            }
            signal.addEventListener("abort", cancel);
            image.src = url;
            await image.decode();
            return image;
        } finally {
            signal.removeEventListener("abort", cancel);
            if (local) {
                URL.revokeObjectURL(url);
            }
        }
    }

    /** Decode one volume off the UI thread when the page can start a worker. */
    async volume(source) {
        const { signal } = this.controller;
        if (location.protocol === "file:") {
            return Volume.read(source, signal);
        }

        // Resolve relative web paths against the page, since the worker lives under js/.
        const url = typeof source === "string" ? new URL(source, location.href).href : source;
        const worker = new Worker("js/webworker.js");
        let cancel;
        try {
            return await new Promise((resolve, reject) => {
                cancel = () => reject(signal.reason);
                signal.addEventListener("abort", cancel);
                worker.onerror = event => {
                    const message = event.message || "Volume reader failed.";
                    reject(new Error(message));
                };
                worker.onmessage = ({ data }) => {
                    if (data.error) {
                        reject(new Error(data.error));
                    } else {
                        resolve(data.volume);
                    }
                };
                worker.postMessage(url);
            });
        } finally {
            signal.removeEventListener("abort", cancel);
            worker.terminate();
        }
    }

    /** Limit simultaneous decodes and account for missing and failed files exactly once. */
    async run(dataset, onResult) {
        const { signal } = this.controller;
        const sources = dataset.sources.entries();
        const concurrency = Math.min(dataset.volume ? 3 : 8, dataset.sources.length);

        // All consumers share the same iterator. Only the active load may update the viewer.
        const consume = async () => {
            for (const [index, source] of sources) {
                if (signal.aborted) {
                    return;
                }
                let result = null;
                let message = "";
                try {
                    if (source) {
                        result = dataset.volume
                            ? await this.volume(source)
                            : await this.image(source, dataset.crossOrigin);
                    }
                } catch (error) {
                    message = error.message;
                }
                if (!signal.aborted) {
                    onResult(index, result, message);
                }
            }
        };

        await Promise.all(Array.from({ length: concurrency }, consume));
    }
}
