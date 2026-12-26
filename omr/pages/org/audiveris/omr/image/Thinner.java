// Added on 2026-12-26 to the classes of Audiveris 5.11.0, for speed
package org.audiveris.omr.image;

import ij.process.ByteProcessor;

import java.util.Arrays;

/**
 * Class <code>Thinner</code> does what ImageJ's ByteProcessor.skeletonize() does to a black on white image,
 * with the same tables (ImageJ is in the public domain) and the same result, but visits only the black pixels.
 */
public abstract class Thinner
{
    /** For each pattern of neighbors: whether to remove the pixel in even passes (1), in odd ones (2) or in both (3). */
    private static final String FIRST = "0000001300311013000000000020303300000000300000000000000020003022" //
            + "0000000000000000000000000000000020000000200020003000000030003020" //
            + "0031001300000001000000000000000131000000000000002000000000000000" //
            + "2313001300000001000000000000000023010001000000003301000022002000";

    /** The same, to remove "stuck" pixels at the end. */
    private static final String SECOND = "0001000000000000000000002022000000000000000000202000000000200000" //
            + "0000000000000000000000000000000000000000000000000000000000000000" //
            + "0100000000000000000000000020000000000000000000000000000020000000" //
            + "0000000000000000000000000000000000100000000000000000000000000000";

    private Thinner ()
    {
    }

    public static void skeletonize (ByteProcessor image)
    {
        final int width = image.getWidth();
        final int height = image.getHeight();
        final byte[] pixels = (byte[]) image.getPixels();

        // With a white margin
        final int stride = width + 2;
        final byte[] ink = new byte[stride * (height + 2)];
        int[] left = new int[1024];
        int count = 0;

        for (int y = 0, i = 0; y < height; y++) {
            for (int x = 0, p = ((y + 1) * stride) + 1; x < width; x++, i++, p++) {
                if (pixels[i] != -1) {
                    ink[p] = 1;

                    if (count == left.length) {
                        left = Arrays.copyOf(left, 2 * count);
                    }

                    left[count++] = p;
                }
            }
        }

        final int[] gone = new int[count];

        for (String text : new String[] { FIRST, SECOND }) {
            final int[] table = new int[256];

            for (int i = 0; i < 256; i++) {
                table[i] = text.charAt(i) - '0';
            }

            int removed;

            do {
                removed = 0;

                for (int bit = 1; bit <= 2; bit++) {
                    int kept = 0;
                    int out = 0;

                    for (int k = 0; k < count; k++) {
                        final int p = left[k];
                        final int around = ink[p - stride - 1] | (ink[p - stride] << 1) | (ink[(p - stride) + 1] << 2)
                                | (ink[p + 1] << 3) | (ink[p + stride + 1] << 4) | (ink[p + stride] << 5)
                                | (ink[(p + stride) - 1] << 6) | (ink[p - 1] << 7);

                        if ((table[around] & bit) != 0) {
                            gone[out++] = p;
                        } else {
                            left[kept++] = p;
                        }
                    }

                    // Only now, as all pixels of a pass see the image as it was before
                    for (int k = 0; k < out; k++) {
                        final int p = gone[k];
                        ink[p] = 0;
                        pixels[((((p / stride) - 1) * width) + (p % stride)) - 1] = -1;
                    }

                    count = kept;
                    removed += out;
                }
            } while (removed > 0);
        }
    }
}
