import java.io.*;
import java.util.List;

/** Starts Audiveris in the browser: BrowserMain work-folder input-file. The native methods are in omr/reader.js. */
public class BrowserMain extends PageReader.Link {
    static native int nextPage ();
    static native void pageCount (int count);
    static native void pageDone (int page, String found);
    /** Reads the words in a grey picture. One line of tab-separated values for each line (L), word (W) and letter (C). */
    public static native String readWords (byte[] grey, int width, int height, boolean oneBlock);

    @Override public int next () { return nextPage(); }
    @Override public void pages (int count) { pageCount(count); }
    @Override public void done (int page, List<String> found) { pageDone(page, String.join("\f", found)); }

    public static void main (String[] args) throws Exception {
        // The folder lives in the browser's storage, so clear what earlier runs left there.
        File[] old = new File("/files").listFiles();
        if (old != null) for (File f : old) if (stale(f)) delete(f);
        new File(args[0]).mkdirs();
        PageReader.link = new BrowserMain();
        Audiveris.main(new String[]{"-batch", "-run", "PageReader", "-output", args[0] + "/out", "--", args[1]});
    }

    // Only folders made here (run + start time), and only after a day, as another tab may still be reading.
    private static boolean stale (File f) {
        return f.getName().matches("run\\d{13}.*") && System.currentTimeMillis() - Long.parseLong(f.getName().substring(3, 16)) > 86400_000L;
    }

    private static void delete (File f) {
        File[] in = f.listFiles();
        if (in != null) for (File x : in) delete(x);
        f.delete();
    }
}
