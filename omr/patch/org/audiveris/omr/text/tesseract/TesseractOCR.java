package org.audiveris.omr.text.tesseract;

import org.audiveris.omr.sheet.Sheet;
import org.audiveris.omr.text.*;
import java.awt.*;
import java.awt.geom.Line2D;
import java.awt.image.BufferedImage;
import java.lang.reflect.Method;
import java.nio.file.*;
import java.util.*;
import java.util.List;

/** Takes the place of Audiveris's class of this name, whose Tesseract library has no Java build for browsers. Hands pictures to tesseract.js. */
public class TesseractOCR implements OCR {
    private static final TesseractOCR INSTANCE = new TesseractOCR();
    public static TesseractOCR getInstance () { return INSTANCE; }
    public SortedSet<String> getSupportedLanguages () { return new TreeSet<>(Set.of("eng")); }
    public double getMinConfidence () { return 0.65; }
    public Path getOcrFolder () { return Paths.get("/files"); }
    public String identify () { return "tesseract.js"; }
    public boolean isAvailable () { return true; }
    public boolean supports (String l) { return true; }

    public List<TextLine> recognize (Sheet sheet, BufferedImage image, Point corner, String language, LayoutMode mode, String label) {
        final int w = image.getWidth(), h = image.getHeight();
        final byte[] grey = new byte[w * h];
        if (image.getType() == BufferedImage.TYPE_BYTE_GRAY) image.getRaster().getDataElements(0, 0, w, h, grey);
        else for (int y = 0, i = 0; y < h; y++) for (int x = 0; x < w; x++) grey[i++] = (byte) (image.getRGB(x, y) >> 8);

        String found;
        try { // BrowserMain has no package, so it can only be reached by name
            Method read = Class.forName("BrowserMain").getMethod("readWords", byte[].class, int.class, int.class, boolean.class);
            found = (String) read.invoke(null, grey, w, h, mode == LayoutMode.SINGLE_BLOCK);
        } catch (ReflectiveOperationException ex) { System.out.println("Words were not read: " + ex); return null; }
        if (found == null) return null;

        List<TextLine> lines = new ArrayList<>();
        TextLine line = null;
        TextWord word = null;
        for (String row : found.split("\n")) {
            String[] v = row.split("\t");
            if (v[0].equals("L")) lines.add(line = new TextLine(sheet));
            else if (v[0].equals("W") && line != null) {
                Rectangle box = box(v, 2);
                if (box.isEmpty()) { word = null; continue; } // Now and then a word comes without a place, which would fail the page
                // The engine does not tell the font size: capitals are about 0.7 of it. Audiveris expects points at 300 dpi.
                word = new TextWord(sheet, box, v[10], new Line2D.Double(num(v[6]), num(v[7]), num(v[8]), num(v[9])), Double.parseDouble(v[1]) / 100,
                    new FontInfo(false, false, Math.max(6, Math.round(box.height / .7f * 72 / 300)), null), line);
                line.appendWord(word);
            } else if (v[0].equals("C") && word != null) word.addChar(new TextChar(box(v, 1), v[5]));
        }
        lines.removeIf(l -> l.getWords().isEmpty() || l.getValue().isBlank());
        if (corner != null) for (TextLine l : lines) l.translate(corner.x, corner.y);
        return lines;
    }

    private static int num (String s) { return (int) Double.parseDouble(s); }
    private static Rectangle box (String[] v, int i) { return new Rectangle(num(v[i]), num(v[i + 1]), num(v[i + 2]), num(v[i + 3])); }
}
