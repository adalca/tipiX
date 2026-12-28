/* global Volume */
"use strict";

importScripts("../ext-js/nifti-reader.min.js", "niitools.js");

/** Transfer the decoded byte buffer to the viewer without copying a whole volume. */
self.onmessage = async ({ data }) => {
    try {
        const volume = await Volume.read(data);
        self.postMessage({ volume }, [volume.pixels.buffer]);
    } catch (error) {
        self.postMessage({ error: error.message });
    }
};
