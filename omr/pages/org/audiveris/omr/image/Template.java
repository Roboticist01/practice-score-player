// Changed on 2026-12-26 from Audiveris 5.11.0, for speed and with the same results: evaluate compares pixels as bits, and may stop early.
//------------------------------------------------------------------------------------------------//
//                                                                                                //
//                                          T e m p l a t e                                       //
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

import org.audiveris.omr.constant.Constant;
import org.audiveris.omr.constant.ConstantSet;
import org.audiveris.omr.glyph.Shape;
import org.audiveris.omr.glyph.ShapeSet;
import org.audiveris.omr.glyph.ShapeSet.HeadMotif;
import static org.audiveris.omr.image.PixelSource.BACKGROUND;
import org.audiveris.omr.math.TableUtil;
import org.audiveris.omr.sheet.ProcessingSwitch;
import org.audiveris.omr.sheet.Scale;
import org.audiveris.omr.sheet.Scale.InterlineScale;
import org.audiveris.omr.ui.symbol.MusicFamily;
import org.audiveris.omr.util.HorizontalSide;
import org.audiveris.omr.util.ByteUtil;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import ij.process.ByteProcessor;

import java.awt.Point;
import java.awt.Rectangle;
import java.awt.geom.Point2D;
import java.awt.geom.Rectangle2D;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Map.Entry;

/**
 * Class <code>Template</code> implements a template to be used for matching evaluation on a
 * distance transform image.
 * <p>
 * There are several topics to consider in a template specification:
 * <dl>
 * <dt><b>Base shape</b></dt>
 * <dd>As of this writing, there are 24 head shapes, as defined by {@link ShapeSet#Heads}
 * collection, organized by {@link HeadMotif} values.
 * Depending upon the various active {@link ProcessingSwitch} values for the sheet at hand,
 * some shapes can be discarded.
 * </dd>
 * <dt><b>Size</b></dt>
 * <dd>Standard size vs small size (for cues and grace notes).</dd>
 * <dt><b>Lines and Stems</b></dt>
 * <dd>These regions will be neutralized in the distance table, hence the templates don't have to
 * cope with them.</dd>
 * </dl>
 * <p>
 * <img alt="Template diagram" src="doc-files/Template.png">
 *
 * @author Hervé Bitteur
 */
public class Template
        implements Anchored
{
    //~ Static fields/initializers -----------------------------------------------------------------

    private static final Constants constants = new Constants();

    private static final Logger logger = LoggerFactory.getLogger(Template.class);

    //~ Instance fields ----------------------------------------------------------------------------

    /** Template shape. */
    private final Shape shape;

    /** Font family. */
    private final MusicFamily family;

    /** Scaling factor. */
    private final int pointSize;

    /** Template width. (perhaps larger than symbol width) */
    private final int width;

    /** Template height. (perhaps larger than symbol height) */
    private final int height;

    /** Symbol slim bounds relative to template. (perhaps a bit smaller than symbol bounds) */
    private final Rectangle slimBounds;

    /**
     * Offsets to defined anchors.
     * An offset is defined as the translation from template upper left corner
     * to the precise anchor location in the symbol.
     */
    private final Map<Anchor, Point2D> offsets = new EnumMap<>(Anchor.class);

    /** The offsets as whole numbers, once asked for. */
    private final Point[] rounded = new Point[Anchor.values().length];

    /** Collection of key points lazily computed for this template. */
    private List<PixelDistance> keyPoints;

    /** The key points as bits. */
    private volatile int[] masks;

    private int maskWords;

    private int maskRows;

    private int foreCount;

    private int backCount;

    private int holeCount;

    //~ Constructors -------------------------------------------------------------------------------

    /**
     * Creates a new Template object with a provided set of points.
     *
     * @param shape      the template specified shape
     * @param family     the music font family
     * @param pointSize  scaling factor
     * @param width      template width
     * @param height     template height
     * @param keyPoints  the set of defining points
     * @param slimBounds symbol slim bounds WRT template bounds
     */
    public Template (Shape shape,
                     MusicFamily family,
                     int pointSize,
                     int width,
                     int height,
                     List<PixelDistance> keyPoints,
                     Rectangle slimBounds)
    {
        this.shape = shape;
        this.family = family;
        this.pointSize = pointSize;
        this.keyPoints = keyPoints != null ? new ArrayList<>(keyPoints) : null;
        this.width = width;
        this.height = height;
        this.slimBounds = slimBounds;
    }

    //~ Methods ------------------------------------------------------------------------------------

    //------//
    // dump //
    //------//
    /**
     * Print this template on standard output.
     */
    public void dump ()
    {
        int[][] vals = new int[width][height];

        for (int[] col : vals) {
            for (int y = 0; y < col.length; y++) {
                col[y] = -1;
            }
        }

        for (PixelDistance pix : getKeyPoints()) {
            vals[pix.x][pix.y] = (int) Math.round(pix.d);
        }

        final String yFormat = TableUtil.printAbscissae(width, height, 3);

        for (int y = 0; y < height; y++) {
            System.out.printf(yFormat, y);

            for (int x = 0; x < width; x++) {
                int val = vals[x][y];

                if (val != -1) {
                    System.out.printf("%3d", val);
                } else {
                    System.out.print("  .");
                }
            }

            System.out.println();
        }

        for (Entry<Anchor, Point2D> entry : offsets.entrySet()) {
            System.out.println(entry.getKey() + " => " + entry.getValue());
        }
    }

    //----------//
    // evaluate //
    //----------//
    /**
     * Evaluate this template at location (x,y) in provided distances table.
     *
     * @param x         pivot location abscissa
     * @param y         pivot location ordinate
     * @param anchor    pivot offset if any, WRT template upper left
     * @param distances the distance table to use
     * @return the weighted average distance computed on all template key positions
     */
    public double evaluate (int x,
                            int y,
                            Anchor anchor,
                            DistanceTable distances)
    {
        return evaluate(x, y, anchor, distances, Double.MAX_VALUE);
    }

    /**
     * Same as above, but gives up once the result is sure to be over a limit, and then returns some value over it.
     * <p>
     * Pixels are compared 32 at a time: the template and the table are both kept as bits, one set for each kind of pixel.
     */
    public double evaluate (int x,
                            int y,
                            Anchor anchor,
                            DistanceTable distances,
                            double limit)
    {
        final Bits bits = Bits.of(distances);
        final int foreWeight = bits.foreWeight;
        final int backWeight = bits.backWeight;
        final int holeWeight = bits.holeWeight;
        int[] m = masks;

        if (m == null) {
            m = buildMasks();
        }

        final Point ul = upperLeft(x, y, anchor);
        final int ox = ul.x;
        final int oy = ul.y;
        final int words = maskWords;

        if ((ox < -Bits.MARGIN) || (ox + (32 * words) > (bits.width + Bits.MARGIN))) {
            return evaluateByPixel(ox, oy, distances);
        }

        final double most = limit * ((foreCount * foreWeight) + (backCount * backWeight) + (holeCount * holeWeight));
        final int[] zero = bits.zero;
        final int[] more = bits.more;
        final int shift = (ox + Bits.MARGIN) & 31;
        final int first = (ox + Bits.MARGIN) >> 5;
        int weights = 0;
        int total = 0;

        for (int r = 0, i = 0; r < maskRows; r++) {
            final int ny = oy + r;

            if ((ny < 0) || (ny >= bits.height)) {
                i += 3 * words;
                continue;
            }

            int p = (ny * bits.stride) + first;

            for (int w = 0; w < words; w++, p++, i += 3) {
                final int z;
                final int n;

                if (shift == 0) {
                    z = zero[p];
                    n = more[p];
                } else {
                    z = (zero[p] >>> shift) | (zero[p + 1] << (32 - shift));
                    n = (more[p] >>> shift) | (more[p + 1] << (32 - shift));
                }

                final int fore = m[i];
                final int back = m[i + 1];
                final int hole = m[i + 2];

                if (fore != 0) {
                    final int bad = foreWeight * Integer.bitCount(fore & n);
                    total += bad;
                    weights += bad + (foreWeight * Integer.bitCount(fore & z));
                }

                if (back != 0) {
                    final int bad = backWeight * Integer.bitCount(back & z);
                    total += bad;
                    weights += bad + (backWeight * Integer.bitCount(back & n));
                }

                if (hole != 0) {
                    final int bad = holeWeight * Integer.bitCount(hole & z);
                    total += bad;
                    weights += bad + (holeWeight * Integer.bitCount(hole & n));
                }
            }

            if (total > most) {
                return Double.MAX_VALUE;
            }
        }

        if (weights == 0) {
            return Double.MAX_VALUE; // Safer
        }

        return (double) total / weights;
    }

    private static int weight (Constant.Ratio ratio)
    {
        final double v = ratio.getValue();

        if (v != Math.rint(v)) {
            throw new IllegalArgumentException("Template weights must be whole numbers");
        }

        return (int) v;
    }

    /** For each row and each word: the bits expected as foreground, background and hole. */
    private synchronized int[] buildMasks ()
    {
        if (masks != null) {
            return masks;
        }

        int right = 0;
        int bottom = 0;

        for (PixelDistance pix : getKeyPoints()) {
            right = Math.max(right, pix.x);
            bottom = Math.max(bottom, pix.y);
        }

        final int words = (right / 32) + 1;
        final int[] m = new int[3 * words * (bottom + 1)];

        for (PixelDistance pix : getKeyPoints()) {
            final int kind = (pix.d == 0) ? 0 : ((pix.d > 0) ? 1 : 2);
            m[(3 * ((pix.y * words) + (pix.x >> 5))) + kind] |= 1 << (pix.x & 31);

            switch (kind) {
                case 0 -> foreCount++;
                case 1 -> backCount++;
                default -> holeCount++;
            }
        }

        maskWords = words;
        maskRows = bottom + 1;
        masks = m;

        return m;
    }

    /** For places partly far outside the image. */
    private double evaluateByPixel (int ox,
                                    int oy,
                                    DistanceTable distances)
    {
        double weights = 0;
        double total = 0;

        for (PixelDistance pix : getKeyPoints()) {
            final int nx = ox + pix.x;
            final int ny = oy + pix.y;

            if ((nx >= 0) && (nx < distances.getWidth()) && (ny >= 0) && (ny < distances.getHeight())) {
                final int actual = distances.getValue(nx, ny);

                if (actual != ChamferDistance.VALUE_UNKNOWN) {
                    final double weight = ((pix.d == 0) ? constants.foreWeight
                            : ((pix.d > 0) ? constants.backWeight : constants.holeWeight)).getValue();
                    weights += weight;

                    if ((actual == 0) != (pix.d == 0)) {
                        total += weight;
                    }
                }
            }
        }

        return (weights == 0) ? Double.MAX_VALUE : (total / weights);
    }

    /** A distance table as bits: where the distance is zero, and where it is more. Neither where it is neutralized. */
    private static class Bits
    {
        static final int MARGIN = 64; // On both sides, without any bits

        static volatile Bits last;

        final DistanceTable table;

        final int width;

        final int height;

        final int stride;

        final int foreWeight = weight(constants.foreWeight);

        final int backWeight = weight(constants.backWeight);

        final int holeWeight = weight(constants.holeWeight);

        final int[] zero;

        final int[] more;

        Bits (DistanceTable table)
        {
            this.table = table;
            width = table.getWidth();
            height = table.getHeight();
            stride = ((width + (2 * MARGIN)) / 32) + 2;
            zero = new int[stride * height];
            more = new int[stride * height];

            for (int y = 0; y < height; y++) {
                for (int x = 0; x < width; x++) {
                    final int val = table.getValue(x, y);

                    if (val != ChamferDistance.VALUE_UNKNOWN) {
                        final int[] to = (val == 0) ? zero : more;
                        to[(y * stride) + ((x + MARGIN) >> 5)] |= 1 << ((x + MARGIN) & 31);
                    }
                }
            }
        }

        /** The table is complete before the first template is tried on it, so its bits are made once. */
        static Bits of (DistanceTable table)
        {
            Bits bits = last;

            if ((bits == null) || (bits.table != table)) {
                last = bits = new Bits(table);
            }

            return bits;
        }
    }

    //--------------//
    // evaluateHole //
    //--------------//
    /**
     * Evaluate only the <b>hole</b> part of template, by measuring ratio of actual white
     * over expected white in template hole.
     *
     * @param x         pivot location abscissa
     * @param y         pivot location ordinate
     * @param anchor    pivot offset if any, WRT template upper left
     * @param distances the distance table to use
     * @return ratio of actual white pixels over expected hole pixels
     */
    public double evaluateHole (int x,
                                int y,
                                Anchor anchor,
                                DistanceTable distances)
    {
        final Point ul = upperLeft(x, y, anchor);

        // Loop through template key positions and read related distance.
        // Compute the mean value on all distances read
        final int imgWidth = distances.getWidth();
        final int imgHeight = distances.getHeight();
        int expectedHoles = 0; // Expected number of white pixels in hole
        int actualHoles = 0; // Actual number of white pixels in hole

        for (PixelDistance pix : getKeyPoints()) {
            int nx = ul.x + pix.x;
            int ny = ul.y + pix.y;

            // Ignore tested point if located out of image
            if ((nx >= 0) && (nx < imgWidth) && (ny >= 0) && (ny < imgHeight)) {
                int actualDist = distances.getValue(nx, ny);

                // Ignore neutralized locations in distance table
                if (actualDist != ChamferDistance.VALUE_UNKNOWN) {
                    // pix.d < 0 for expected hole, expected negative distance to nearest foreground
                    if (pix.d < 0) {
                        expectedHoles++;

                        if (actualDist != 0) {
                            actualHoles++;
                        }
                    }
                }
            }
        }

        if (expectedHoles == 0) {
            return 0;
        } else {
            return (double) actualHoles / expectedHoles;
        }
    }

    //-----------//
    // getBounds //
    //-----------//
    /**
     * Report the template bounds knowing the symbol box.
     *
     * @param sBox the slim symbol box
     * @return the template box
     */
    public Rectangle getBounds (Rectangle sBox)
    {
        return new Rectangle(sBox.x - slimBounds.x, sBox.y - slimBounds.y, width, height);
    }

    //-------------//
    // getBoundsAt //
    //-------------//
    @Override
    public Rectangle2D getBoundsAt (double x,
                                    double y,
                                    Anchor anchor)
    {
        final Point2D offset = getOffset(anchor);

        return new Rectangle2D.Double(x - offset.getX(), y - offset.getY(), width, height);
    }

    //-------------//
    // getBoundsAt //
    //-------------//
    public Rectangle getBoundsAt (int x,
                                  int y,
                                  Anchor anchor)
    {
        final Point offset = getOffset(anchor);

        return new Rectangle(x - offset.x, y - offset.y, width, height);
    }

    //-----------//
    // getFamily //
    //-----------//
    public MusicFamily getFamily ()
    {
        return family;
    }

    //---------------------//
    // getForegroundPixels //
    //---------------------//
    /**
     * Collect the image foreground pixels located under the template foreground areas.
     *
     * @param tplBox absolute positioning of template box in global image
     * @param image  global image to be read
     * @return the collection of foreground pixels, relative to template box.
     */
    public List<Point> getForegroundPixels (Rectangle tplBox,
                                            ByteProcessor image)
    {
        final int imgWidth = image.getWidth();
        final int imgHeight = image.getHeight();
        final List<Point> fores = new ArrayList<>();

        for (PixelDistance pix : getKeyPoints()) {
            if (pix.d != 0) {
                continue;
            }

            int nx = tplBox.x + pix.x;
            int ny = tplBox.y + pix.y;

            if ((nx >= 0) && (nx < imgWidth) && (ny >= 0) && (ny < imgHeight)) {
                // Check if we have some image foreground there
                int val = image.get(nx, ny);

                if (val == 0) {
                    fores.add(new Point(pix.x, pix.y));
                }
            }
        }

        return fores;
    }

    //---------------------//
    // getForegroundPixels //
    //---------------------//
    /**
     * Collect the image foreground pixels located under the template foreground areas,
     * with some additional margin.
     *
     * @param tplBox  positioning of template box in provided image
     * @param image   the provided image to be read
     * @param dilated true for applying dilation on foreground areas
     * @return the collection of foreground pixels, relative to template box.
     */
    public List<Point> getForegroundPixels (Rectangle tplBox,
                                            ByteProcessor image,
                                            boolean dilated)
    {
        final List<Point> fores = getForegroundPixels(tplBox, image);

        if (!dilated) {
            return fores;
        }

        int dilation = InterlineScale.toPixels(pointSize / 4, constants.dilation);

        // Populate an enlarged buffer with these foreground pixels
        final Rectangle bufBox = new Rectangle(tplBox);
        bufBox.grow(dilation, dilation);

        final ByteProcessor buf = new ByteProcessor(bufBox.width, bufBox.height);
        ByteUtil.fill(buf, BACKGROUND);

        for (Point p : fores) {
            buf.set(p.x + dilation, p.y + dilation, 0);
        }

        // Dilate the foreground areas
        for (int i = 0; i < dilation; i++) {
            buf.dilate();
        }

        // Retrieve the new collection of foreground pixels
        fores.clear();

        for (int y = 0; y < bufBox.height; y++) {
            for (int x = 0; x < bufBox.width; x++) {
                if (buf.get(x, y) == 0) {
                    fores.add(new Point(x - dilation, y - dilation));
                }
            }
        }

        return fores;
    }

    //-----------//
    // getHeight //
    //-----------//
    @Override
    public int getHeight ()
    {
        return height;
    }

    //--------------//
    // getKeyPoints //
    //--------------//
    /**
     * Report the collection of defined keyPoints.
     *
     * @return the keyPoints
     */
    public List<PixelDistance> getKeyPoints ()
    {
        if (keyPoints == null) {
            keyPoints = TemplateFactory.retrieveKeyPoints(shape, family, pointSize);
        }

        return keyPoints;
    }

    //-----------//
    // getOffset //
    //-----------//
    @Override
    public Point getOffset (Anchor anchor)
    {
        Point point = rounded[anchor.ordinal()];

        if (point == null) {
            final Point2D offset = offsets.get(anchor);
            final HorizontalSide side = anchor.hSide();

            // We have to round abscissa in symmetrical manner around slim rectangle
            final double shift = (side == null) ? 0 : ((side == HorizontalSide.LEFT) ? (-0.001) : 0.001);
            point = new Point(
                    (int) Math.round((offset.getX() - 0.5) + shift),
                    (int) Math.round(offset.getY() - 0.5));
            rounded[anchor.ordinal()] = point;
        }

        return new Point(point);
    }

    //-------------//
    // getOffset2D //
    //-------------//
    /**
     * Report the precise template offset as a Point2D for the provided anchor.
     *
     * @param anchor provided anchor
     * @return precise offset, relative to template upper left corner.
     */
    public Point2D getOffset2D (Anchor anchor)
    {
        return offsets.get(anchor);
    }

    //------------//
    // getOffsets //
    //------------//
    public Map<Anchor, Point2D> getOffsets ()
    {
        return Collections.unmodifiableMap(offsets);
    }

    //--------------//
    // getPointSize //
    //--------------//
    /**
     * Report the pointSize for this template.
     *
     * @return pointSize value
     */
    public int getPointSize ()
    {
        return pointSize;
    }

    //----------//
    // getShape //
    //----------//
    /**
     * Report the specified shape of the template.
     *
     * @return the template shape
     */
    public Shape getShape ()
    {
        return shape;
    }

    //---------------//
    // getSlimBounds //
    //---------------//
    public Rectangle getSlimBounds ()
    {
        return new Rectangle(slimBounds);
    }

    //-----------------//
    // getSlimBoundsAt //
    //-----------------//
    /**
     * Report the symbol slim bounds when positioning anchor at location (x,y).
     *
     * @param x      abscissa for anchor
     * @param y      ordinate for anchor
     * @param anchor chosen anchor
     * @return the corresponding slim symbol bounds
     */
    public Rectangle getSlimBoundsAt (int x,
                                      int y,
                                      Anchor anchor)
    {
        final Rectangle tplBox = getBoundsAt(x, y, anchor);
        final Rectangle slimBox = getSlimBounds();
        slimBox.translate(tplBox.x, tplBox.y);

        return slimBox;
    }

    //----------//
    // getWidth //
    //----------//
    @Override
    public int getWidth ()
    {
        return width;
    }

    //-----------//
    // putOffset //
    //-----------//
    @Override
    public final void putOffset (Anchor anchor,
                                 double dx,
                                 double dy)
    {
        offsets.put(anchor, new Point2D.Double(dx, dy));
        rounded[anchor.ordinal()] = null;
    }

    //----------//
    // toString //
    //----------//
    @Override
    public String toString ()
    {
        StringBuilder sb = new StringBuilder(getClass().getSimpleName()).append('{');

        sb.append(shape);

        sb.append(" w:").append(width).append(",h:").append(height);
        sb.append(" keyPoints:").append(keyPoints != null ? keyPoints.size() : null);

        if ((slimBounds.width != width) || (slimBounds.height != height)) {
            sb.append("\n slim:").append(slimBounds);
        }
        //
        //        for (Entry<Anchor, Point2D> entry : offsets.entrySet()) {
        //            final Point2D offset = entry.getValue();
        //            sb.append("\n ").append(entry.getKey()).append(PointUtil.toString(offset));
        //        }
        //
        return sb.append("}").toString();
    }

    //-----------//
    // upperLeft //
    //-----------//
    /**
     * Report template upper-left location, knowing anchor location.
     *
     * @param x      pivot abscissa in image
     * @param y      pivot ordinate in image
     * @param anchor chosen anchor
     * @return template upper-left corner in image
     */
    private Point upperLeft (int x,
                             int y,
                             Anchor anchor)
    {
        // Offset to apply to location?
        if (anchor != null) {
            final Point offset = getOffset(anchor);

            return new Point(x - offset.x, y - offset.y);
        }

        return new Point(x, y);
    }

    //~ Static Methods -----------------------------------------------------------------------------

    //----------//
    // dilation //
    //----------//
    /**
     * Report the erasing dilation value applied on templates.
     *
     * @return the dilation fraction
     */
    public static Scale.Fraction dilation ()
    {
        return constants.dilation;
    }

    //----------//
    // impactOf //
    //----------//
    /**
     * Convert a matching distance to an impact value.
     *
     * @param distance matching distance
     * @return resulting impact
     */
    public static double impactOf (double distance)
    {
        return 1 - (distance / maxDistanceHigh());
    }

    //-----------------//
    // maxDistanceHigh //
    //-----------------//
    /**
     * Report the high maximum distance, used to compute grades.
     *
     * @return high maximum
     */
    public static double maxDistanceHigh ()
    {
        return constants.maxDistanceHigh.getValue();
    }

    /**
     * Report the low maximum distance, used to keep candidates.
     *
     * @return low maximum
     */
    //----------------//
    // maxDistanceLow //
    //----------------//
    public static double maxDistanceLow ()
    {
        return constants.maxDistanceLow.getValue();
    }

    /**
     * Report the really bad distance, used to stop any matching test.
     *
     * @return really bad distance
     */
    //-------------------//
    // reallyBadDistance //
    //-------------------//
    public static double reallyBadDistance ()
    {
        return constants.reallyBadDistance.getValue();
    }

    //-------------------//
    // retrieveKeyPoints //
    //-------------------//
    private static void retrieveKeyPoints ()
    {
        // TO BE IMPLEMENTED...
    }

    //~ Inner Classes ------------------------------------------------------------------------------

    //-----------//
    // Constants //
    //-----------//
    private static class Constants
            extends ConstantSet
    {
        private final Constant.Ratio backWeight = new Constant.Ratio(
                1.0,
                "Weight assigned to template exterior background pixels");

        private final Constant.Ratio foreWeight = new Constant.Ratio(
                6.0,
                "Weight assigned to template foreground pixels");

        private final Constant.Ratio holeWeight = new Constant.Ratio(
                4.0,
                "Weight assigned to template interior background pixels");

        private final Scale.Fraction dilation = new Scale.Fraction(
                0.2,
                "Dilation applied on a note head to be erased");

        private final Constant.Double maxDistanceHigh = new Constant.Double(
                "distance",
                0.5,
                "Maximum matching distance");

        private final Constant.Double maxDistanceLow = new Constant.Double(
                "distance",
                0.40,
                "Good matching distance");

        private final Constant.Double reallyBadDistance = new Constant.Double(
                "distance",
                1.0,
                "Really bad matching distance");
    }
}
