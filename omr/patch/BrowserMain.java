import java.io.*;

/** Starts Audiveris in the browser: BrowserMain work-folder input-file. Scores come out as work-folder/result-N.musicxml. */
public class BrowserMain {
    public static void main (String[] args) throws Exception {
        File work = new File(args[0]);
        // The folder lives in the browser's storage, so clear what earlier runs left there.
        File[] old = new File("/files").listFiles();
        if (old != null) for (File f : old) if (stale(f)) delete(f);
        work.mkdirs();
        System.setProperty("score.results", args[0]);
        Audiveris.main(new String[]{
            "-batch", "-transcribe", "-run", "ScoreWriter", "-output", args[0] + "/out", "--", args[1]});
    }

    // Only folders made here (run + start time), and only after an hour, as another tab may still be reading.
    private static boolean stale (File f) {
        return f.getName().matches("run\\d{13}") && System.currentTimeMillis() - Long.parseLong(f.getName().substring(3)) > 3600_000L;
    }

    private static void delete (File f) {
        File[] in = f.listFiles();
        if (in != null) for (File x : in) delete(x);
        f.delete();
    }
}
