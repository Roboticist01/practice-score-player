import jakarta.xml.bind.*;
import jakarta.xml.bind.annotation.*;
import java.io.*;
import java.lang.reflect.*;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.audiveris.omr.score.PartwiseBuilder;
import org.audiveris.omr.score.Score;
import org.audiveris.omr.sheet.Book;
import org.audiveris.omr.step.RunClass;
import org.audiveris.proxymusic.ScorePartwise;

/**
 * Audiveris runs this on the finished book. It writes each movement as MusicXML, straight from the proxymusic
 * annotations, and exits at once: Audiveris's own export and clean-up do not return in the browser's Java engine.
 */
public class ScoreWriter extends RunClass {
    public ScoreWriter (Book book, SortedSet<Integer> sheetIds) { super(book, sheetIds); }

    @Override
    public void process () {
        int status = 0, count = 0;
        for (Score score : book.getScores()) {
            try (OutputStream out = new FileOutputStream(System.getProperty("score.results") + "/result-" + (count + 1) + ".musicxml")) {
                out.write(toXml(PartwiseBuilder.build(score)).getBytes(StandardCharsets.UTF_8));
                System.out.println("Movement " + ++count + " written");
            } catch (Exception ex) { ex.printStackTrace(); status = 1; }
        }
        System.exit(status);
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
