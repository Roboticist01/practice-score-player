// Changed on 2026-12-26 from Audiveris 5.11.0, for speed and with the same results: windows that are mostly white or mostly black are settled by counting those.
//------------------------------------------------------------------------------------------------//
//                                                                                                //
//                                      M e d i a n F i l t e r                                   //
//                                                                                                //
//------------------------------------------------------------------------------------------------//
// <editor-fold defaultstate="collapsed" desc="hdr">
//
//  Copyright © Audiveris 2026. All rights reserved.
//
//  This program is free software: you can redistribute it and/or modify it under the terms of the
//  GNU Affero General Public License as published by the Free Software Foundation, either version
//  3 of the License, or (at your option) any later version.
//
//  This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
//  without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
//  See the GNU Affero General Public License for more details.
//
//  You should have received a copy of the GNU Affero General Public License along with this
//  program.  If not, see <http://www.gnu.org/licenses/>.
//------------------------------------------------------------------------------------------------//
// </editor-fold>
package org.audiveris.omr.image;

import java.util.Arrays;

import ij.process.ByteProcessor;

/**
 * Class <code>MedianGrayFilter</code> allows to run a median filter on an input image,
 * assumed to contain only gray values [0..255].
 *
 * @author Hervé Bitteur
 */
public class MedianGrayFilter
        extends AbstractGrayFilter
{
    //~ Instance fields ----------------------------------------------------------------------------

    /** Desired radius for the filter. */
    private final int radius;

    //~ Constructors -------------------------------------------------------------------------------

    /**
     * Creates a new MedianGrayFilter object.
     *
     * @param radius desired radius for the filter (1 for 3x3 filter, 2 for 5x5, etc)
     */
    public MedianGrayFilter (int radius)
    {
        this.radius = radius;
    }

    //~ Methods ------------------------------------------------------------------------------------

    //--------//
    // filter //
    //--------//
    @Override
    public void filter (final ByteProcessor input,
                        final ByteProcessor output)
    {
        final int width = input.getWidth();
        final int height = input.getHeight();
        final int[] histogram = new int[256];
        final byte[] in = (byte[]) input.getPixels();
        final int full = (2 * radius) + 1;
        final int half = ((full * full) + 1) / 2;
        final int[] whites = new int[width]; // White and black pixels in the window's part of each column
        final int[] blacks = new int[width];
        Arrays.fill(histogram, 0);

        for (int y = 0; y < height; y++) {
            final boolean inRows = (y >= radius) && (y < (height - radius));
            int white = 0;
            int black = 0;

            if (inRows) {
                for (int x = 0; x < width; x++) {
                    int w = 0;
                    int b = 0;

                    for (int p = ((y - radius) * width) + x, end = p + (full * width); p < end; p += width) {
                        if (in[p] == -1) {
                            w++;
                        } else if (in[p] == 0) {
                            b++;
                        }
                    }

                    whites[x] = w;
                    blacks[x] = b;

                    if (x < (full - 1)) {
                        white += w;
                        black += b;
                    }
                }
            }

            for (int x = 0; x < width; x++) {
                if (inRows && (x >= radius) && (x < (width - radius))) {
                    white += whites[x + radius];
                    black += blacks[x + radius];

                    final int w = white;
                    final int b = black;
                    white -= whites[x - radius];
                    black -= blacks[x - radius];

                    if (w >= half) {
                        output.set(x, y, 255);
                        continue;
                    } else if (b >= half) {
                        output.set(x, y, 0);
                        continue;
                    }
                }

                int rad = radius;

                if ((x - rad) < 0) {
                    rad = x;
                }

                if ((y - rad) < 0) {
                    rad = y;
                }

                if ((x + rad) >= width) {
                    rad = width - 1 - x;
                }

                if ((y + rad) >= height) {
                    rad = height - 1 - y;
                }

                Arrays.fill(histogram, 0); // Brute force!

                for (int i = x - rad; i <= (x + rad); i++) {
                    for (int j = y - rad; j <= (y + rad); j++) {
                        int val = input.get(i, j);
                        histogram[val]++;
                    }
                }

                // Pick up the median value
                final int side = (2 * rad) + 1;
                final int medianCount = ((side * side) + 1) / 2;
                int median = 255;
                int sum = 0;

                while (sum < medianCount) {
                    sum += histogram[median];
                    median--;
                }

                output.set(x, y, median + 1);
            }
        }
    }
}
