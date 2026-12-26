import jakarta.xml.bind.*;
import jakarta.xml.bind.annotation.*;
import java.io.*;
import java.lang.reflect.*;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.audiveris.omr.score.*;
import org.audiveris.omr.sheet.*;
import org.audiveris.omr.constant.Constant;
import org.audiveris.omr.image.ImageLoading;
import org.audiveris.omr.step.OmrStep;
import org.audiveris.omr.step.RunClass;
import org.audiveris.proxymusic.ScorePartwise;

/**
 * Audiveris runs this on a file instead of its own book handling. It reads one page at a time, in the order asked for,
 * forgets each page once it is written, and leaves joining the pages to js/merge.js.
 *
 * Every staff group of every system becomes a part of its own ("P1" up to the number of parts in all systems), as
 * Audiveris would otherwise match them by name, which fails on scores where instruments come and go.
 */
public class PageReader extends RunClass {
    /** Where page numbers come from and results go: standard input and files here, the web page in the browser. */
    public static class Link {
        private final BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
        private final File dir = new File(System.getProperty("score.results", "."));

        /** The next page to read, or 0 when there are no more. */
        public int next () throws IOException {
            String s = in.readLine();
            return s == null || s.isBlank() ? 0 : Integer.parseInt(s.trim());
        }

        public void pages (int count) { System.out.println("PAGES " + count); }

        /** One file for each movement on the page. The page is done once all are there. */
        public void done (int page, List<String> found) throws IOException {
            for (int i = 0; i < found.size(); i++)
                try (OutputStream out = new FileOutputStream(new File(dir, "page-" + page + "-" + i + ".xml"))) {
                    out.write(found.get(i).getBytes(StandardCharsets.UTF_8));
                }
            System.out.println("DONE " + page + " " + found.size());
        }
    }

    public static Link link;

    public PageReader (Book book, SortedSet<Integer> sheetIds) { super(book, sheetIds); }

    @Override
    public void process () {
        if (link == null) link = new Link();
        int status = 0;
        try {
            link.pages(book.getStubs().size());
            for (int n; (n = link.next()) > 0;) link.done(n, read(n));
        } catch (Throwable ex) { ex.printStackTrace(System.out); status = 1; }
        System.out.flush();
        System.exit(status); // Audiveris's own clean-up does not return in the browser's Java engine
    }

    private List<String> read (int n) {
        List<String> found = new ArrayList<>();
        SheetStub stub = n <= book.getStubs().size() ? book.getStub(n) : null;
        if (stub == null) return found;
        System.out.println("READING " + n);
        try {
            sharpen(stub);
            List<Score> scores = new ArrayList<>();
            book.transcribe(List.of(stub), scores, false);
            for (Score score : scores) {
                String systems = separate(score, stub);
                if (!systems.isEmpty()) found.add(toXml(PartwiseBuilder.build(score)).replaceFirst("<score-partwise", "<!--systems " + systems + "--><score-partwise"));
            }
        } catch (Exception ex) { // A cover or a page of text: carry on with the next page
            System.out.println("Page " + n + " gave no music: " + ex);
        } finally {
            stub.setModified(false); // so that it is dropped, not stored
            stub.swapSheet();
        }
        return found;
    }

    private static final int GAP = 20; // pixels between staff lines that Audiveris reads best
    private static int dpi = 300;

    /** Draws the page again, larger or smaller, if its staves are far from the best size. The next pages start from that. */
    private static void sharpen (SheetStub stub) throws Exception {
        if (!stub.getBook().getInputPath().toString().toLowerCase().endsWith(".pdf")) return;
        stub.reachStep(OmrStep.SCALE, false);
        int gap = stub.getSheet().getScale().getInterline(), want = Math.max(120, Math.min(500, Math.round((float) dpi * GAP / gap)));
        if (gap >= GAP * .85 && gap <= GAP * 1.6 || Math.abs(want - dpi) < 30) return;
        Field all = ImageLoading.class.getDeclaredField("constants"); all.setAccessible(true);
        Field one = all.get(null).getClass().getDeclaredField("pdfResolution"); one.setAccessible(true);
        ((Constant.Integer) one.get(all.get(null))).setValue(dpi = want);
        System.out.println("Staff lines are " + gap + " pixels apart, so pages are drawn at " + dpi + " dpi");
        stub.reset();
    }

    /** Numbers the parts of all systems in a row. Returns how many parts each system has. */
    private static String separate (Score score, SheetStub stub) {
        List<LogicalPart> all = new ArrayList<>();
        StringBuilder counts = new StringBuilder();
        for (PageRef page : score.getPageRefs(List.of(stub))) for (SystemRef system : page.getSystems()) {
            for (PartRef ref : system.getParts()) {
                LogicalPart part = new LogicalPart(all.size() + 1, ref.getStaffCount(), ref.getStaffConfigs());
                part.setName(ref.getName());
                all.add(part);
                ref.setLogicalId(part.getId());
                ref.getRealPart().setId(part.getId());
            }
            counts.append(counts.isEmpty() ? "" : " ").append(system.getParts().size());
        }
        score.setLogicalParts(all);
        return counts.toString();
    }

    private static String toXml (ScorePartwise score) throws Exception {
        StringBuilder b = new StringBuilder(1 << 20);
        b.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        element(b, "score-partwise", score);
        return b.toString();
    }

    private static class Slot { Field f; int kind; String name; Map<Class<?>, String> names; } // 0 attribute, 1 element, 2 refs, 3 text
    private static final Map<Class<?>, Slot[]> SLOTS = new HashMap<>();

    private static String or (String name, Field f) { return name.equals("##default") ? f.getName() : name; }

    private static Slot[] slots (Class<?> c) {
        Slot[] known = SLOTS.get(c);
        if (known != null) return known;
        List<Slot> attrs = new ArrayList<>(), elems = new ArrayList<>();
        for (Class<?> k = c; k != Object.class; k = k.getSuperclass()) {
            for (Field f : k.getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers()) || f.isAnnotationPresent(XmlTransient.class)) continue;
                f.setAccessible(true);
                Slot s = new Slot(); s.f = f;
                XmlAttribute a = f.getAnnotation(XmlAttribute.class);
                XmlElements many = f.getAnnotation(XmlElements.class);
                XmlElement one = f.getAnnotation(XmlElement.class);
                if (a != null) {
                    s.name = or(a.name(), f);
                    if (a.namespace().endsWith("xlink")) s.name = "xlink:" + s.name;
                    if (a.namespace().endsWith("namespace")) s.name = "xml:" + s.name;
                    attrs.add(s); continue;
                }
                if (f.isAnnotationPresent(XmlValue.class)) s.kind = 3;
                else if (f.isAnnotationPresent(XmlElementRefs.class) || f.isAnnotationPresent(XmlElementRef.class)) s.kind = 2;
                else {
                    s.kind = 1; s.name = (one != null) ? or(one.name(), f) : f.getName();
                    if (many != null) { s.names = new HashMap<>(); for (XmlElement e : many.value()) s.names.putIfAbsent(e.type(), e.name()); }
                }
                elems.add(s);
            }
        }
        XmlType t = c.getAnnotation(XmlType.class);
        if (t != null && t.propOrder().length > 1) {
            List<String> order = Arrays.asList(t.propOrder());
            elems.sort(Comparator.comparingInt(s -> order.indexOf(s.f.getName())));
        }
        attrs.addAll(elems);
        Slot[] out = attrs.toArray(new Slot[0]); SLOTS.put(c, out); return out;
    }

    /** The text of a simple value, or null if it is an object with parts of its own. */
    private static String text (Object v) throws Exception {
        if (v instanceof BigDecimal) return ((BigDecimal) v).toPlainString();
        if (v instanceof Enum) {
            XmlEnumValue n = ((Enum<?>) v).getDeclaringClass().getField(((Enum<?>) v).name()).getAnnotation(XmlEnumValue.class);
            return n != null ? n.value() : ((Enum<?>) v).name();
        }
        return v.getClass().getName().startsWith("java") || v.getClass().getName().contains("xerces") ? v.toString() : null;
    }

    private static void esc (StringBuilder b, String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '<') b.append("&lt;"); else if (c == '&') b.append("&amp;"); else if (c == '"') b.append("&quot;"); else b.append(c);
        }
    }

    private static void element (StringBuilder b, String name, Object v) throws Exception {
        String t = text(v);
        b.append('<').append(name);
        if (t != null) { b.append('>'); esc(b, t); b.append("</").append(name).append(">\n"); return; }
        boolean open = false;
        for (Slot s : slots(v.getClass())) {
            Object x = s.f.get(v);
            if (x == null) continue;
            if (s.kind == 0) {
                String a = text(x);
                if (a == null) a = idOf(x); // a reference to a part or instrument
                b.append(' ').append(s.name).append("=\""); esc(b, a); b.append('"');
                continue;
            }
            if (!open) { b.append('>'); open = true; }
            for (Object o : x instanceof List ? (List<?>) x : Collections.singletonList(x)) {
                if (o == null) continue;
                if (s.kind == 3) esc(b, text(o));
                else if (s.kind == 2) { if (o instanceof JAXBElement) { JAXBElement<?> e = (JAXBElement<?>) o; if (e.getValue() != null) element(b, e.getName().getLocalPart(), e.getValue()); } else if (o instanceof String) esc(b, (String) o); }
                else element(b, s.names != null && s.names.containsKey(o.getClass()) ? s.names.get(o.getClass()) : s.name, o);
            }
        }
        if (open) b.append("</").append(name).append(">\n"); else b.append("/>\n");
    }

    private static String idOf (Object x) throws Exception {
        for (Slot s : slots(x.getClass())) if (s.f.isAnnotationPresent(XmlID.class)) return String.valueOf(s.f.get(x));
        return "";
    }
}
