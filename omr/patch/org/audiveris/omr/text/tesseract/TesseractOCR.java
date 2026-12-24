package org.audiveris.omr.text.tesseract;

import org.audiveris.omr.sheet.Sheet;
import org.audiveris.omr.text.OCR;
import org.audiveris.omr.text.TextLine;
import java.awt.Point;
import java.awt.image.BufferedImage;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.SortedSet;
import java.util.TreeSet;

/** Stands in for the native text reader, which has no browser build. Music is read as usual; words are not. */
public class TesseractOCR implements OCR {
    private static final TesseractOCR INSTANCE = new TesseractOCR();
    public static TesseractOCR getInstance () { return INSTANCE; }
    public SortedSet<String> getSupportedLanguages () { return new TreeSet<>(); }
    public double getMinConfidence () { return 0.65; }
    public Path getOcrFolder () { return Paths.get("/files"); }
    public String identify () { return NO_OCR; }
    public boolean isAvailable () { return false; }
    public List<TextLine> recognize (Sheet s, BufferedImage i, Point p, String l, LayoutMode m, String label) { return null; }
    public boolean supports (String l) { return false; }
}
