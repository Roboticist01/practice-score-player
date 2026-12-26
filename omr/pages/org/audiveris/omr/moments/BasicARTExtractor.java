// Changed on 2026-12-26 from Audiveris 5.11.0, for speed and with the same results: all functions are looked up together.
//------------------------------------------------------------------------------------------------//
//                                                                                                //
//                               B a s i c A R T E x t r a c t o r                                //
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
package org.audiveris.omr.moments;

import org.audiveris.omr.constant.Constant;
import org.audiveris.omr.constant.ConstantSet;
import static org.audiveris.omr.moments.ARTMoments.ANGULAR;
import static org.audiveris.omr.moments.ARTMoments.RADIAL;
import org.audiveris.omr.util.StopWatch;

import java.awt.image.WritableRaster;

/**
 * Class <code>BasicARTExtractor</code> implements extraction of ART Moments.
 * <p>
 * See MPEG-7 Experimentation Model for the original C++ code
 *
 * @author Hervé Bitteur
 */
public class BasicARTExtractor
        extends AbstractExtractor<ARTMoments>
{
    //~ Static fields/initializers -----------------------------------------------------------------

    private static final Constants constants = new Constants();

    // Zernike basis function radius
    private static final int LUT_RADIUS = 50;

    /** Real values of ARTMoments basis function */
    private static final LUT[][] realLuts = new LUT[ANGULAR][RADIAL];

    /** Imaginary values of ARTMoments basis function */
    private static final LUT[][] imagLuts = new LUT[ANGULAR][RADIAL];

    /** For each location in the tables: the real and imaginary values of all functions. */
    private static final double[][] values;

    static {
        initLUT();

        final int size = realLuts[0][0].getSize();
        values = new double[size * size][2 * ANGULAR * RADIAL];

        for (int x = 0, i = 0; x < size; x++) {
            for (int y = 0; y < size; y++, i++) {
                for (int p = 0, k = 0; p < ANGULAR; p++) {
                    for (int r = 0; r < RADIAL; r++) {
                        values[i][k++] = realLuts[p][r].interpolate(x, y);
                        values[i][k++] = imagLuts[p][r].interpolate(x, y);
                    }
                }
            }
        }
    }

    //~ Constructors -------------------------------------------------------------------------------

    /**
     * Creates a new BasicARTExtractor object and process the provided foreground points.
     */
    public BasicARTExtractor ()
    {
    }

    //~ Methods ------------------------------------------------------------------------------------

    //----------------//
    // extractMoments //
    //----------------//
    @Override
    protected void extractMoments ()
    {
        final LUT anyLut = realLuts[0][0]; // Just for LUT dimensions
        final int lutRadius = anyLut.getRadius();
        final double centerX = center.getX();
        final double centerY = center.getY();

        // Coefficients, real part & imaginary part
        final double[][] coeffReal = new double[ANGULAR][RADIAL];
        final double[][] coeffImag = new double[ANGULAR][RADIAL];

        final int size = anyLut.getSize();
        final double[] sums = new double[2 * ANGULAR * RADIAL];

        for (int i = 0; i < mass; i++) {
            // Map image coordinates to LUT coordinates
            double x = xx[i] - centerX;
            double y = yy[i] - centerY;
            double lx = ((x * lutRadius) / radius) + lutRadius;
            double ly = ((y * lutRadius) / radius) + lutRadius;

            // Summation of basis function
            if (anyLut.contains(lx, ly)) {
                final int ix = (int) lx;
                final int iy = (int) ly;

                if ((ix < (size - 1)) && (iy < (size - 1))) {
                    // What BasicLUT.interpolate does, for all tables at once
                    final double fx = lx - ix;
                    final double fy = ly - iy;
                    final double[] v00 = values[(ix * size) + iy];
                    final double[] v10 = values[((ix + 1) * size) + iy];
                    final double[] v01 = values[(ix * size) + iy + 1];
                    final double[] v11 = values[((ix + 1) * size) + iy + 1];

                    for (int k = 0; k < sums.length; k++) {
                        final double a = v00[k];
                        final double b = v01[k];
                        final double va = a + (fx * (v10[k] - a));
                        final double vb = b + (fx * (v11[k] - b));
                        sums[k] += va + (fy * (vb - va));
                    }
                } else {
                    for (int p = 0, k = 0; p < ANGULAR; p++) {
                        for (int r = 0; r < RADIAL; r++) {
                            sums[k++] += realLuts[p][r].interpolate(lx, ly);
                            sums[k++] += imagLuts[p][r].interpolate(lx, ly);
                        }
                    }
                }
            }
        }

        for (int p = 0, k = 0; p < ANGULAR; p++) {
            for (int r = 0; r < RADIAL; r++) {
                coeffReal[p][r] = sums[k++];
                coeffImag[p][r] = -sums[k++];
            }
        }

        // Save to descriptor
        for (int p = 0; p < ANGULAR; p++) {
            for (int r = 0; r < RADIAL; r++) {
                double real = coeffReal[p][r] / mass;
                double imag = coeffImag[p][r] / mass;
                descriptor.setMoment(p, r, Math.hypot(imag, real));

                //                descriptor.setArgument(p, r, Math.atan2(imag, real));
                //                descriptor.setReal(p, r, real);
                //                descriptor.setImag(p, r, imag);
            }
        }
    }

    @Override
    public void reconstruct (WritableRaster raster)
    {
        ///throw new UnsupportedOperationException("Not supported yet.");
    }

    //~ Static Methods -----------------------------------------------------------------------------

    //---------//
    // initLUT //
    //---------//
    /**
     * Compute, once for all, the lookup table values.
     */
    private static void initLUT ()
    {
        final StopWatch watch = new StopWatch("LUT");
        watch.start("initLUT");

        // Allocate LUT's
        for (int p = 0; p < ANGULAR; p++) {
            for (int r = 0; r < RADIAL; r++) {
                realLuts[p][r] = new BasicLUT(LUT_RADIUS);
                imagLuts[p][r] = new BasicLUT(LUT_RADIUS);
            }
        }

        final LUT anyLut = realLuts[0][0]; // Just for template
        final int lutSize = anyLut.getSize();
        final int lutRadius = anyLut.getRadius();

        for (int x = 0; x < lutSize; x++) {
            double tx = (x - lutRadius) / (double) lutRadius; // [-1..+1]

            for (int y = 0; y < lutSize; y++) {
                double ty = (y - lutRadius) / (double) lutRadius; // [-1..+1]
                double rad = Math.hypot(tx, ty); // [0..sqrt(2)]

                if (rad < 1) {
                    // We are within unit circle
                    double angle = Math.atan2(ty, tx);

                    for (int p = 0; p < ANGULAR; p++) {
                        for (int r = 0; r < RADIAL; r++) {
                            double temp = Math.cos(rad * Math.PI * r);
                            realLuts[p][r].assign(x, y, temp * Math.cos(angle * p));
                            imagLuts[p][r].assign(x, y, temp * Math.sin(angle * p));
                        }
                    }
                } else {
                    // We are on or outside unit circle, so let's set value to 0
                    for (int p = 0; p < ANGULAR; p++) {
                        for (int r = 0; r < RADIAL; r++) {
                            realLuts[p][r].assign(x, y, 0);
                            imagLuts[p][r].assign(x, y, 0);
                        }
                    }
                }
            }
        }

        if (constants.printWatch.isSet()) {
            watch.print();
        }
    }

    //~ Inner Classes ------------------------------------------------------------------------------

    //-----------//
    // Constants //
    //-----------//
    private static class Constants
            extends ConstantSet
    {
        private final Constant.Boolean printWatch = new Constant.Boolean(
                false,
                "Should we print out the stop watch?");
    }
}
