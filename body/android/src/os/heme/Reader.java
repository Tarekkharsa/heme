package os.heme;

import android.annotation.TargetApi;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeProvider;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** What TalkBack and other readers find on the screen: each thing the kernel lists is a view of its own to them,
 *  with its place, its words and what it is. Pressing one is a tap in its middle. */
@SuppressWarnings("deprecation") // what replaces these is not on older systems
final class Reader extends AccessibilityNodeProvider {
    /** `caret`, `other` and `hint` are for a page to write on: where its caret stands, the other end of what is chosen, and what the field is called. */
    private static final class Part { int id; String what, text, hint = ""; final Rect r = new Rect(); int x, y, caret, other; }
    private final Screen screen;
    private final Map<String, Integer> ids = new HashMap<>(); // a thing keeps its number, or the reader would lose its place
    private List<Part> parts = new ArrayList<>();
    private Set<String> heard = new HashSet<>();
    private boolean first = true;
    private int next = 1, at = -1, under = -1;

    Reader(Screen s) { screen = s; }

    private static String same(String s) { return s.replaceAll("[0-9]+", "0"); }

    /** The list from the kernel; a cell is `cell` pixels wide and twice as high. */
    void take(String all, int left, int top, int cell) {
        List<Part> now = new ArrayList<>();
        Set<String> said = new HashSet<>(), used = new HashSet<>();
        StringBuilder fresh = new StringBuilder(), was = new StringBuilder(), is = new StringBuilder();
        for (String line : all.split("\n")) {
            String[] f = line.split("\t", -1);
            if (f[0].equals("said") && f.length == 2) {
                said.add(same(f[1]));
                if (!heard.contains(same(f[1]))) fresh.append(f[1]).append(' ');
            }
            // A line without a tab: a page to write on, with its text and its caret. It takes the place of the field that shows its words.
            String[] u = f.length == 1 ? line.split("\u001f", -1) : f;
            boolean edit = f.length == 1 && u.length == 6 && u[0].equals("edit");
            if (f.length != 3 && !edit) continue;
            String[] n = (edit ? u[1] : f[1]).split(" ");
            if (n.length != 4) continue;
            Part p = new Part();
            p.what = edit ? "edit" : f[0]; p.text = edit ? u[5].replace('\u001e', '\n') : f[2];
            if (edit) try {
                p.caret = Math.max(0, Math.min(p.text.length(), Integer.parseInt(u[2]))); p.other = Math.max(0, Math.min(p.text.length(), Integer.parseInt(u[3]))); p.hint = u[4];
            } catch (NumberFormatException e) { continue; }
            int x = Integer.parseInt(n[0]), y = Integer.parseInt(n[1]), w = Integer.parseInt(n[2]), h = Integer.parseInt(n[3]);
            p.r.set(left + x * cell, top + y * 2 * cell, left + (x + w) * cell, top + (y + h) * 2 * cell);
            p.x = x + w / 2; p.y = y + h / 2;
            if (edit) for (int i = now.size() - 1; i >= 0; i--) if (now.get(i).what.equals("field") && now.get(i).r.equals(p.r)) now.remove(i);
            // The page keeps its number while its text changes, or the reader would lose its place at every letter.
            String key = edit ? "edit" : (p.what.equals("on") || p.what.equals("off") ? "box" : p.what) + same(p.text);
            while (!used.add(key)) key += "+";
            Integer id = ids.get(key);
            if (id == null) { if (ids.size() > 2000) ids.clear(); ids.put(key, id = next++); }
            p.id = id;
            now.add(p);
        }
        for (Part p : parts) was.append(p.id).append(p.what).append(p.text).append(p.r.top).append('\n');
        for (Part p : now) is.append(p.id).append(p.what).append(p.text).append(p.r.top).append('\n');
        Part wrote = null, writes = null;
        for (Part p : parts) if (p.what.equals("edit")) wrote = p;
        for (Part p : now) if (p.what.equals("edit")) writes = p;
        parts = now;
        if (wrote != null && writes != null && wrote.id == writes.id) written(wrote, writes);
        heard = said;
        if (at >= 0 && find(at) == null) at = -1;
        if (!was.toString().contentEquals(is)) screen.sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED);
        if (fresh.length() > 0 && !first) screen.announceForAccessibility(fresh.toString().trim());
        first = false;
    }

    private Part find(int id) { for (Part p : parts) if (p.id == id) return p; return null; }

    @Override public AccessibilityNodeInfo createAccessibilityNodeInfo(int id) {
        if (id == HOST_VIEW_ID) {
            AccessibilityNodeInfo n = AccessibilityNodeInfo.obtain(screen);
            screen.onInitializeAccessibilityNodeInfo(n);
            for (Part p : parts) n.addChild(screen, p.id);
            n.setScrollable(true);
            n.addAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD); n.addAction(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
            return n;
        }
        Part p = find(id);
        if (p == null) return null;
        AccessibilityNodeInfo n = AccessibilityNodeInfo.obtain(screen, id);
        boolean box = p.what.equals("on") || p.what.equals("off"), edit = p.what.equals("edit"), press = box || edit || p.what.equals("button") || p.what.equals("field");
        n.setPackageName(screen.getContext().getPackageName());
        n.setClassName(box ? "android.widget.CheckBox" : p.what.equals("button") ? "android.widget.Button" : p.what.equals("field") || edit ? "android.widget.EditText" : p.what.equals("picture") ? "android.widget.ImageView" : "android.widget.TextView");
        n.setText(p.text);
        n.setParent(screen);
        n.setBoundsInParent(p.r);
        int[] on = new int[2]; screen.getLocationOnScreen(on);
        Rect r = new Rect(p.r); r.offset(on[0], on[1]);
        n.setBoundsInScreen(r);
        n.setEnabled(true); n.setVisibleToUser(true);
        if (box) { n.setCheckable(true); n.setChecked(p.what.equals("on")); }
        // A text with its lines and its caret, which a reader goes through by the letter, the word and the line.
        if (edit) {
            n.setEditable(true); n.setMultiLine(true); n.setFocusable(true); n.setFocused(true);
            n.setTextSelection(Math.min(p.caret, p.other), Math.max(p.caret, p.other));
            n.setMovementGranularities(AccessibilityNodeInfo.MOVEMENT_GRANULARITY_CHARACTER | AccessibilityNodeInfo.MOVEMENT_GRANULARITY_WORD | AccessibilityNodeInfo.MOVEMENT_GRANULARITY_LINE | AccessibilityNodeInfo.MOVEMENT_GRANULARITY_PARAGRAPH);
            if (Build.VERSION.SDK_INT >= 26) Oreo.hint(n, p.hint); else n.setContentDescription(p.hint);
        }
        if (press) { n.setClickable(true); n.addAction(AccessibilityNodeInfo.ACTION_CLICK); }
        if (p.what.equals("head") && Build.VERSION.SDK_INT >= 28) Pie.heading(n);
        n.setAccessibilityFocused(id == at);
        n.addAction(id == at ? AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS : AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS);
        return n;
    }
    @TargetApi(28) private static final class Pie { static void heading(AccessibilityNodeInfo n) { n.setHeading(true); } }
    @TargetApi(26) private static final class Oreo { static void hint(AccessibilityNodeInfo n, String s) { n.setHintText(s); } }

    /** What changed on the page to write on, told as a field tells it: the letters that came or went, and where the caret is now. */
    private void written(Part was, Part is) {
        if (!screen.heardNow() || screen.getParent() == null) return;
        if (!was.text.equals(is.text)) {
            int a = 0, most = Math.min(was.text.length(), is.text.length());
            while (a < most && was.text.charAt(a) == is.text.charAt(a)) a++;
            int b = 0;
            while (b < most - a && was.text.charAt(was.text.length() - 1 - b) == is.text.charAt(is.text.length() - 1 - b)) b++;
            AccessibilityEvent e = event(is, AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED);
            e.setBeforeText(was.text); e.setFromIndex(a); e.setRemovedCount(was.text.length() - a - b); e.setAddedCount(is.text.length() - a - b);
            screen.getParent().requestSendAccessibilityEvent(screen, e);
        }
        if (was.caret != is.caret || was.other != is.other || !was.text.equals(is.text)) {
            AccessibilityEvent e = event(is, AccessibilityEvent.TYPE_VIEW_TEXT_SELECTION_CHANGED);
            e.setFromIndex(Math.min(is.caret, is.other)); e.setToIndex(Math.max(is.caret, is.other)); e.setItemCount(is.text.length());
            screen.getParent().requestSendAccessibilityEvent(screen, e);
        }
    }
    private AccessibilityEvent event(Part p, int what) {
        AccessibilityEvent e = AccessibilityEvent.obtain(what);
        e.setPackageName(screen.getContext().getPackageName());
        e.setClassName("android.widget.EditText");
        e.setSource(screen, p.id);
        e.getText().add(p.text);
        return e;
    }

    @Override public boolean performAction(int id, int action, Bundle more) {
        if (id == HOST_VIEW_ID) {
            if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD || action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) { screen.page(action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD); return true; }
            return screen.performAccessibilityAction(action, more);
        }
        Part p = find(id);
        if (p == null) return false;
        switch (action) {
            case AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS:
                if (at == id) return false;
                int old = at; at = id;
                if (old >= 0) tell(old, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED);
                screen.invalidate();
                tell(id, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED);
                return true;
            case AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS:
                if (at != id) return false;
                at = -1;
                tell(id, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED);
                return true;
            case AccessibilityNodeInfo.ACTION_CLICK:
                screen.press(p.x, p.y, p.what.equals("field") || p.what.equals("edit"));
                tell(id, AccessibilityEvent.TYPE_VIEW_CLICKED);
                return true;
        }
        return false;
    }

    @Override public List<AccessibilityNodeInfo> findAccessibilityNodeInfosByText(String text, int id) {
        List<AccessibilityNodeInfo> out = new ArrayList<>();
        for (Part p : parts) if (p.text.toLowerCase(java.util.Locale.ROOT).contains(text.toLowerCase(java.util.Locale.ROOT))) out.add(createAccessibilityNodeInfo(p.id));
        return out;
    }

    /** With TalkBack a finger that explores arrives as a mouse that hovers. */
    boolean hover(MotionEvent e) {
        int now = -1;
        if (e.getActionMasked() != MotionEvent.ACTION_HOVER_EXIT) for (Part p : parts) if (p.r.contains((int) e.getX(), (int) e.getY())) now = p.id;
        if (now == under) return now >= 0;
        int was = under; under = now;
        if (now >= 0) tell(now, AccessibilityEvent.TYPE_VIEW_HOVER_ENTER);
        if (was >= 0) tell(was, AccessibilityEvent.TYPE_VIEW_HOVER_EXIT);
        return true;
    }

    private void tell(int id, int what) {
        if (!screen.heardNow()) return; // Android ends a program that speaks when nobody listens
        Part p = find(id);
        AccessibilityEvent e = AccessibilityEvent.obtain(what);
        e.setPackageName(screen.getContext().getPackageName());
        e.setClassName(View.class.getName());
        e.setSource(screen, id);
        if (p != null) e.getText().add(p.text);
        if (screen.getParent() != null) screen.getParent().requestSendAccessibilityEvent(screen, e);
    }
}
