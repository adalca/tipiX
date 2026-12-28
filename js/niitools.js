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

/* global nifti */
/* exported Volume */
"use strict";

/** Decode one volume into compact display bytes in NIfTI storage order. */
class Volume {
    /** Read a local File or a fetched response, including gzip-compressed data. */
    static async read(source, signal) {
        let file = source;
        if (typeof source === "string") {
            file = await fetch(source, { signal });
            if (!file.ok) {
                throw new Error("Could not load volume (HTTP " + file.status + ").");
            }
        }

        let bytes = await file.arrayBuffer();
        if (nifti.isCompressed(bytes)) {
            bytes = await nifti.decompressAsync(bytes);
        }
        const header = nifti.readHeader(bytes);
        const [rank, width, height, slices, time, channels] = header.dims;
        const depth = rank < 3 ? 1 : slices;
        const planar = rank >= 5 && channels === 3;
        const rgb = header.datatypeCode === nifti.NIFTI1.TYPE_RGB24;
        const shape = [width, height, depth];
        if (rank < 2 || rank > 7 || !shape.every(size => Number.isSafeInteger(size) && size > 0)) {
            throw new Error("Invalid NIfTI dimensions.");
        }

        // Each file contributes one column. Never silently discard a time point or channel.
        const extra = header.dims.slice(6, rank + 1);
        if ((rank >= 4 && time > 1) || extra.some(size => size > 1)) {
            throw new Error("Choose one 3D volume per NIfTI file.");
        }
        if (rank >= 5 && channels > 1 && (!planar || rgb)) {
            throw new Error("Expected a scalar or three-channel NIfTI volume.");
        }

        const voxels = width * height * depth;
        const count = planar || rgb ? 3 * voxels : voxels;
        const offset = header.vox_offset;
        const length = count * (rgb ? 1 : header.numBitsPerVoxel / 8);
        const headerSize = header instanceof nifti.NIFTI2 ? 544 : 352;
        const validOffset = Number.isSafeInteger(offset) && offset >= headerSize;
        if (!validOffset || !Number.isSafeInteger(length) || offset + length > bytes.byteLength) {
            throw new Error("Invalid NIfTI data offset or truncated volume.");
        }

        if (rgb && header.numBitsPerVoxel !== 24) {
            throw new Error("Invalid NIfTI RGB voxel size.");
        }

        const data = new DataView(bytes, offset, length);
        const pixels = rgb
            ? new Uint8Array(bytes, offset, count)
            : Volume.scale(data, header, count);
        return { width, height, depth, pixels, planar, rgb };
    }

    /** Scale finite scalar values together across all slices, honoring byte order and slope. */
    static scale(data, header, count) {
        const formats = {
            2: ["getUint8", 1], 4: ["getInt16", 2], 8: ["getInt32", 4], 16: ["getFloat32", 4],
            64: ["getFloat64", 8], 256: ["getInt8", 1], 512: ["getUint16", 2],
            768: ["getUint32", 4],
        };
        const [method, step] = formats[header.datatypeCode] || [];
        if (!method || header.numBitsPerVoxel !== 8 * step) {
            throw new Error("Unsupported NIfTI voxel type.");
        }
        const slope = header.scl_slope || 1;
        const intercept = header.scl_slope ? header.scl_inter || 0 : 0;
        const sample = i => data[method](i * step, header.littleEndian) * slope + intercept;

        // Keep zero black for nonnegative data and include negative values without wrapping.
        let low = 0;
        let high = -Infinity;
        for (let i = 0; i < count; i++) {
            const value = sample(i);
            if (Number.isFinite(value)) {
                low = Math.min(low, value);
                high = Math.max(high, value);
            }
        }

        const pixels = new Uint8ClampedArray(count);
        if (high > low) {
            const scale = 255 / (high - low);
            for (let i = 0; i < count; i++) {
                const value = sample(i);
                pixels[i] = Number.isFinite(value) ? (value - low) * scale : 0;
            }
        }
        return pixels;
    }

    /** Render one slice, reversing rows and slice order as in the original viewer. */
    static slice(volume, row) {
        const { width, height, depth, pixels, planar, rgb } = volume;
        const plane = width * height;
        const start = (depth - 1 - row) * plane;
        const stride = planar ? plane * depth : Number(rgb);
        const image = new ImageData(width, height);

        // Input is scalar, planar RGB or interleaved RGB. Canvas expects interleaved RGBA.
        for (let y = 0; y < height; y++) {
            let source = start + (height - y - 1) * width;
            let target = y * width * 4;
            for (let x = 0; x < width; x++, source++, target += 4) {
                const index = rgb ? 3 * source : source;
                image.data[target] = pixels[index];
                image.data[target + 1] = pixels[index + stride];
                image.data[target + 2] = pixels[index + 2 * stride];
                image.data[target + 3] = 255;
            }
        }
        return image;
    }
}
