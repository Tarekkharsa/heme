package os.heme;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.UiModeManager;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.graphics.PixelFormat;
import android.os.Build;
import android.text.Editable;
import android.text.InputType;
import android.view.DisplayCutout;
import android.view.InputDevice;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.RoundedCorner;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.WindowInsets;
import android.view.accessibility.AccessibilityManager;
import android.view.inputmethod.BaseInputConnection;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;

/** Where the kernel is seen, and where fingers, keys and the soft keyboard come in. */
@SuppressLint("ViewConstructor")
final class Screen extends SurfaceView implements SurfaceHolder.Callback {
    static final int ENTER = 13, ESC = 27, BACK = 8, TAB = 9;
    private static final int UP = 0x10001, DOWN = 0x10002, LEFT = 0x10003, RIGHT = 0x10004, HOME = 0x10005, END = 0x10006, PGUP = 0x10007, PGDN = 0x10008, DELETE = 0x10009, F0 = 0x10020;
    static final int TALK = 0x10029, TALKED = 0x10049, HANG_UP = 0x1004A; // F9 is held to talk, and the second says it was let go
    private static final int SHIFT = 1, CTRL = 2, ALT = 4, SUPER = 8;

    private final Core core;
    private final InputMethodManager typing;
    private int cols, rows, cell = 10, left, top; // a cell is `cell` pixels wide and twice as high
    private int inL, inT, inR, inB, keyboard; // what the edges and the soft keyboard cover
    private int cellX, cellY;
    private boolean pressed, moved, talking;
    private int finger;
    private float turned;
    private Typed typed;
    boolean asRound; // only for tests

    Screen(Context c, Core core) {
        super(c);
        this.core = core;
        typing = (InputMethodManager) c.getSystemService(Context.INPUT_METHOD_SERVICE);
        getHolder().setFormat(PixelFormat.RGBX_8888);
        getHolder().addCallback(this);
        setFocusable(true); setFocusableInTouchMode(true);
        if (Build.VERSION.SDK_INT >= 26) setDefaultFocusHighlightEnabled(false);
        reader = (AccessibilityManager) c.getSystemService(Context.ACCESSIBILITY_SERVICE);
    }

    // Size.

    @Override public void surfaceCreated(SurfaceHolder h) { }
    @Override public void surfaceChanged(SurfaceHolder h, int format, int w, int ht) { measureCells(); core.surface(h.getSurface()); }
    @Override public void surfaceDestroyed(SurfaceHolder h) { core.surface(null); }
    @Override protected void onSizeChanged(int w, int h, int ow, int oh) { super.onSizeChanged(w, h, ow, oh); measureCells(); }

    @SuppressWarnings("deprecation")
    @Override public WindowInsets onApplyWindowInsets(WindowInsets in) {
        if (Build.VERSION.SDK_INT >= 30) New.insets(this, in);
        else {
            inL = in.getSystemWindowInsetLeft(); inT = in.getSystemWindowInsetTop(); inR = in.getSystemWindowInsetRight(); inB = in.getStableInsetBottom();
            int all = in.getSystemWindowInsetBottom();
            // Old systems give one number for the navigation bar and the keyboard.
            keyboard = all > inB ? all : 0;
            inB = keyboard > 0 ? 0 : all;
            if (Build.VERSION.SDK_INT >= 28) Pie.insets(this, in);
        }
        measureCells();
        return in;
    }
    /** Calls that older systems don't have stay in classes that are only loaded where they exist. */
    @TargetApi(28) private static final class Pie {
        static void insets(Screen s, WindowInsets in) {
            DisplayCutout c = in.getDisplayCutout();
            if (c == null) return;
            s.inL = Math.max(s.inL, c.getSafeInsetLeft()); s.inT = Math.max(s.inT, c.getSafeInsetTop());
            s.inR = Math.max(s.inR, c.getSafeInsetRight()); s.inB = Math.max(s.inB, c.getSafeInsetBottom());
        }
    }
    @TargetApi(30) private static final class New {
        static void insets(Screen s, WindowInsets in) {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            s.inL = i.left; s.inT = i.top; s.inR = i.right; s.inB = i.bottom;
            s.keyboard = in.getInsets(WindowInsets.Type.ime()).bottom;
            if (Build.VERSION.SDK_INT >= 31 && !in.isRound()) Round.insets(s, in);
        }
    }
    @TargetApi(31) private static final class Round {
        static void insets(Screen s, WindowInsets in) {
            int r = 0;
            for (int at = 0; at < 4; at++) { RoundedCorner c = in.getRoundedCorner(at); if (c != null) r = Math.max(r, c.getRadius()); }
            int m = (int) (r * 0.293f) + 1; // here the corner of a square just touches the curve
            if (r > 0) { s.inL = Math.max(s.inL, m); s.inT = Math.max(s.inT, m); s.inR = Math.max(s.inR, m); s.inB = Math.max(s.inB, m); }
        }
    }

    void measureCells() {
        int w = getWidth(), h = getHeight();
        if (w <= 0 || h <= 0) return;
        Configuration c = getResources().getConfiguration();
        boolean round = asRound || Build.VERSION.SDK_INT >= 23 && c.isScreenRound();
        int l = inL, t = inT, r = inR, b = inB;
        if (round && !Core.knowsRound()) { // the largest square in the circle
            int m = (int) (Math.min(w, h) * 0.1465f) + 1;
            l = r = (w - Math.min(w, h)) / 2 + m; t = b = (h - Math.min(w, h)) / 2 + m;
        }
        int wide = w - l - r;
        // Eight dp for a letter, about 45 on a phone: the buttons under the thumb are then 48 dp high.
        // The kernel draws its letters from outlines, so any width is sharp.
        float want = getResources().getDisplayMetrics().density * c.fontScale * 0.8f;
        UiModeManager mode = (UiModeManager) getContext().getSystemService(Context.UI_MODE_SERVICE);
        // A television is seen from across the room: about 27 lines, whatever its density says.
        if (mode != null && mode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) want = Math.max(want, h / 540f);
        int s = Math.min(64, Math.max(10, Math.round(want * 10)));
        while (s > 10 && (wide / s < 18 || (h - t - b) / (2 * s) < 8)) s--;
        s = Core.wide(s, core.size, wide);
        int below = keyboard > 0 && (h - t - Math.max(keyboard, b)) / (2 * s) >= 6 ? Math.max(keyboard, b) : b;
        int high = h - t - below;
        int nc = Math.max(8, Math.min(400, wide / s)), nr = Math.max(4, Math.min(150, high / (2 * s)));
        cols = nc; rows = nr; cell = s;
        left = Math.max(0, l + (wide - nc * s) / 2); top = Math.max(0, t + (high - nr * 2 * s) / 2);
        core.shape(cols, rows, cell, left, top, w * h, round);
    }

    // Fingers.

    @SuppressLint("ClickableViewAccessibility")
    @SuppressWarnings("fallthrough")
    @Override public boolean onTouchEvent(MotionEvent e) {
        // Only the first finger counts, also when another one stays longer.
        if (e.getActionMasked() == MotionEvent.ACTION_DOWN) finger = e.getPointerId(0);
        int at = e.findPointerIndex(finger);
        if (at < 0) return true;
        int x = (int) Math.floor((e.getX(at) - left) / (float) cell), y = (int) Math.floor((e.getY(at) - top) / (2f * cell));
        x = Math.max(0, Math.min(cols - 1, x)); y = Math.max(0, Math.min(rows - 1, y));
        boolean under = (e.getFlags() & MotionEvent.FLAG_WINDOW_IS_OBSCURED) != 0;
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                if ((e.getButtonState() & MotionEvent.BUTTON_SECONDARY) != 0) { // a mouse: the menu
                    requestFocus(); letGo(); core.point(4, x, y, false);
                    return true;
                }
                pressed = true; moved = false; cellX = x; cellY = y;
                requestFocus();
                forget();
                core.point(0, x, y, false, under);
                return true;
            case MotionEvent.ACTION_MOVE:
                if (!pressed || x == cellX && y == cellY) return true;
                moved = true; cellX = x; cellY = y;
                core.point(1, x, y, false);
                return true;
            case MotionEvent.ACTION_POINTER_UP:
                if (e.getActionIndex() != at) return true;
            case MotionEvent.ACTION_UP:
                if (!pressed) return true;
                pressed = false;
                core.point(2, x, y, !moved, under);
                return true;
            case MotionEvent.ACTION_CANCEL:
                letGo();
                return true;
        }
        return true;
    }

    /** Ends whatever is held: a touch that Android took away, or a talk key when Heme lost the keyboard. */
    void letGo() {
        if (talking) { talking = false; core.key(TALKED, 0); }
        if (!pressed) return;
        pressed = false;
        core.point(3, cellX, cellY, false); // taken away: it must never say yes to anything
    }

    void keyboard(boolean open) {
        if (open) { requestFocus(); typing.showSoftInput(this, 0); }
        else typing.hideSoftInputFromWindow(getWindowToken(), 0);
    }

    /** The mouse wheel, and the crown or bezel of a watch. */
    @Override public boolean onGenericMotionEvent(MotionEvent e) {
        if (e.getAction() != MotionEvent.ACTION_SCROLL) return super.onGenericMotionEvent(e);
        turned += e.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER) ? e.getAxisValue(MotionEvent.AXIS_SCROLL) : e.getAxisValue(MotionEvent.AXIS_VSCROLL);
        for (; turned >= 1; turned--) core.key(PGUP, 0);
        for (; turned <= -1; turned++) core.key(PGDN, 0);
        return true;
    }

    // For people who hear the screen.

    private final AccessibilityManager reader;
    private final AccessibilityManager.AccessibilityStateChangeListener reads = this::read;
    private final Reader parts = new Reader(this);
    private void read(boolean on) { core.read(on ? 700 : 0); }
    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (reader != null) { reader.addAccessibilityStateChangeListener(reads); read(reader.isEnabled()); }
    }
    @Override protected void onDetachedFromWindow() { super.onDetachedFromWindow(); if (reader != null) reader.removeAccessibilityStateChangeListener(reads); }

    boolean heardNow() { return reader != null && reader.isEnabled(); }
    void words(String all) { parts.take(all, left, top, cell); }
    @Override public android.view.accessibility.AccessibilityNodeProvider getAccessibilityNodeProvider() { return parts; }
    @Override public boolean dispatchHoverEvent(MotionEvent e) {
        return reader != null && reader.isEnabled() && reader.isTouchExplorationEnabled() && parts.hover(e) || super.dispatchHoverEvent(e);
    }
    /** What the reader pressed for somebody, in cells. */
    void press(int x, int y, boolean text) {
        forget();
        core.point(0, x, y, false); core.point(2, x, y, true);
        if (text) keyboard(true);
    }
    void page(boolean on) { core.key(on ? PGDN : PGUP, 0); }

    // Keys.

    private static int plain(int code) {
        if (code >= KeyEvent.KEYCODE_F1 && code <= KeyEvent.KEYCODE_F12) return F0 + 1 + code - KeyEvent.KEYCODE_F1;
        switch (code) {
            case KeyEvent.KEYCODE_DPAD_UP: return UP;
            case KeyEvent.KEYCODE_DPAD_DOWN: return DOWN;
            case KeyEvent.KEYCODE_DPAD_LEFT: return LEFT;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return RIGHT;
            case KeyEvent.KEYCODE_MOVE_HOME: return HOME;
            case KeyEvent.KEYCODE_MOVE_END: return END;
            case KeyEvent.KEYCODE_PAGE_UP: case KeyEvent.KEYCODE_CHANNEL_UP: case KeyEvent.KEYCODE_BUTTON_L1: return PGUP;
            case KeyEvent.KEYCODE_PAGE_DOWN: case KeyEvent.KEYCODE_CHANNEL_DOWN: case KeyEvent.KEYCODE_BUTTON_R1: return PGDN;
            case KeyEvent.KEYCODE_FORWARD_DEL: return DELETE;
            case KeyEvent.KEYCODE_DEL: return BACK;
            case KeyEvent.KEYCODE_TAB: return TAB;
            case KeyEvent.KEYCODE_ESCAPE: case KeyEvent.KEYCODE_BUTTON_B: return ESC;
            case KeyEvent.KEYCODE_ENTER: case KeyEvent.KEYCODE_NUMPAD_ENTER: case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_BUTTON_A: return ENTER;
            case KeyEvent.KEYCODE_MENU: case KeyEvent.KEYCODE_BUTTON_START: return F0 + 2; // the launcher
        }
        return 0;
    }

    private int accent;
    private boolean held;

    @Override public boolean onKeyDown(int code, KeyEvent e) {
        // A remote has no letters: holding its middle button brings the keyboard, so Enter waits for the release.
        if (code == KeyEvent.KEYCODE_DPAD_CENTER) {
            if (e.getRepeatCount() == 0) { held = false; e.startTracking(); }
            else if (!held && e.isLongPress()) { held = true; keyboard(true); }
            return true;
        }
        int mods = (e.isShiftPressed() ? SHIFT : 0) | (e.isCtrlPressed() ? CTRL : 0) | (e.isAltPressed() ? ALT : 0) | (e.isMetaPressed() ? SUPER : 0);
        int k = plain(code);
        if (k == TALK) {
            if (e.getRepeatCount() == 0 && !talking) { talking = true; core.key(TALK, mods); }
            return true;
        }
        if (k != 0) {
            if (k == BACK && typed != null) typed.rubOut(); else forget();
            core.key(k, mods);
            return true;
        }
        int meta = e.getMetaState();
        // The right Alt types third symbols on many layouts; if it does here, it is not a shortcut.
        boolean third = (meta & KeyEvent.META_ALT_RIGHT_ON) != 0 && e.getUnicodeChar(meta & ~KeyEvent.META_CTRL_MASK) != 0;
        int c = e.getUnicodeChar(meta & ~(KeyEvent.META_CTRL_MASK | KeyEvent.META_META_MASK | (third ? 0 : KeyEvent.META_ALT_MASK)));
        if (c == 0) return super.onKeyDown(code, e);
        if (third) mods &= ~(ALT | CTRL);
        if ((c & KeyCharacterMap.COMBINING_ACCENT) != 0) { accent = c & KeyCharacterMap.COMBINING_ACCENT_MASK; return true; }
        if (accent != 0) { int both = KeyCharacterMap.getDeadChar(accent, c); if (both != 0) c = both; accent = 0; }
        if ((mods & ALT) != 0) c = Character.toLowerCase(c);
        forget();
        core.key(typed(c), mods);
        return true;
    }
    @Override public boolean onKeyUp(int code, KeyEvent e) {
        if (code == KeyEvent.KEYCODE_DPAD_CENTER) {
            if (!held && !e.isCanceled()) { forget(); core.key(ENTER, 0); }
            return true;
        }
        if (plain(code) == TALK) {
            if (talking) { talking = false; core.key(TALKED, 0); }
            return true;
        }
        return super.onKeyUp(code, e);
    }
    @SuppressWarnings("deprecation")
    @Override public boolean onKeyMultiple(int code, int count, KeyEvent e) {
        if (code != KeyEvent.KEYCODE_UNKNOWN || e.getCharacters() == null) return super.onKeyMultiple(code, count, e);
        forget();
        letters(e.getCharacters());
        return true;
    }

    /** The kernel takes 0x10000 to 0x100FF for keys. The few characters with those numbers get a bit
     *  that says so, or a text somebody pastes could press the button that listens. */
    private static int typed(int c) { return c >> 8 == 0x100 ? c | 0x200000 : c; }
    private void letters(String s) {
        for (int i = 0, c; i < s.length(); i += Character.charCount(c)) {
            c = s.codePointAt(i);
            if (c == '\n' || c == '\r') core.key(ENTER, 0);
            else if (c >= 32 || c == TAB) core.key(typed(c), 0);
        }
    }

    // The soft keyboard.

    @Override public boolean onCheckIsTextEditor() { return true; }
    @Override public InputConnection onCreateInputConnection(EditorInfo info) {
        info.inputType = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
        info.imeOptions = EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_FULLSCREEN | EditorInfo.IME_FLAG_NO_EXTRACT_UI;
        info.initialSelStart = info.initialSelEnd = 0;
        return typed = new Typed();
    }
    /** What was typed before no longer stands before the cursor. */
    private void forget() { if (typed != null && typed.getEditable().length() > 0) { typed.clear(); typing.restartInput(this); } }

    /**
     * Keyboards don't send keys: they edit a text, and change their mind about its last word. So
     * they get a text to edit, and after each change the kernel gets the difference as keys:
     * backspaces back to where the two are still the same, then the new letters.
     */
    private final class Typed extends BaseInputConnection {
        private String sent = "";
        private int depth;
        Typed() { super(Screen.this, true); }

        void clear() { Editable t = getEditable(); BaseInputConnection.removeComposingSpans(t); t.clear(); sent = ""; }
        void rubOut() {
            Editable t = getEditable();
            int n = t.length();
            if (n > 0) t.delete(n - Character.charCount(Character.codePointBefore(t, n)), n);
            sent = t.toString();
        }
        private boolean pass(boolean ok) {
            if (depth > 0) return ok;
            String now = getEditable().toString();
            int same = 0;
            while (same < now.length() && same < sent.length() && now.charAt(same) == sent.charAt(same)) same++;
            if (same > 0 && Character.isHighSurrogate(now.charAt(same - 1))) same--;
            for (int i = sent.codePointCount(same, sent.length()); i > 0; i--) core.key(BACK, 0);
            String fresh = now.substring(same);
            sent = now;
            letters(fresh);
            if (fresh.indexOf('\n') >= 0) forget();
            // A line can grow long over time; the keyboard only needs its end.
            else if (now.length() > 2000 && getComposingSpanStart(getEditable()) < 0) forget();
            return ok;
        }
        @Override public boolean beginBatchEdit() { depth++; return true; }
        @Override public boolean endBatchEdit() { if (depth > 0) depth--; if (depth == 0) pass(true); return depth > 0; }
        @Override public boolean commitText(CharSequence s, int at) { return pass(super.commitText(s, 1)); }
        @Override public boolean setComposingText(CharSequence s, int at) { return pass(super.setComposingText(s, 1)); }
        @Override public boolean finishComposingText() { return pass(super.finishComposingText()); }
        // The kernel's cursor is always at the end of the line, so this one is too.
        @Override public boolean setSelection(int from, int to) { return true; }
        @Override public boolean deleteSurroundingText(int before, int after) {
            // What was there before this text began is unknown here, but it can still be rubbed out.
            for (int more = before - getEditable().length(); more > 0; more--) core.key(BACK, 0);
            for (int i = 0; i < after; i++) core.key(DELETE, 0);
            return pass(super.deleteSurroundingText(before, 0));
        }
        @Override public boolean performEditorAction(int action) { finishComposingText(); clear(); typing.restartInput(Screen.this); core.key(ENTER, 0); return true; }
    }
}
