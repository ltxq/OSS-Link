package dev.osslink.remote;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.accessibilityservice.GestureDescription.StrokeDescription;
import android.accessibilityservice.InputMethod;
import android.graphics.Path;
import android.graphics.Point;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.inputmethod.EditorInfo;

/**
 * The finger of the phone in the game on this real phone. Its owner has to switch it on in the settings of Android, and it
 * does something only while the screen is shared: whoever controls it is seen doing so. It reads nothing but the text field
 * that is being written in, and only to write there. All of it on the main thread.
 */
public final class HandService extends AccessibilityService {
   private static volatile HandService now;
   private final Handler main = new Handler(Looper.getMainLooper());
   /** A finger that is down: the stroke that was sent last, and where it ends. */
   private StrokeDescription stroke;
   private float x;
   private float y;
   /** Android is still drawing the last piece. */
   private boolean flying;
   private long sentAt;
   private float toX;
   private float toY;
   private boolean up;
   /** The next touch began before the last one was over. */
   private boolean next;
   private float nextX;
   private float nextY;
   private boolean nextUp;

   static boolean on() {
      return now != null;
   }

   private interface What {
      void with(HandService h);
   }

   private static void run(What what) {
      HandService h = now;
      if (h != null && ShareService.on()) {
         h.main.post(() -> {
            if (now == h && ShareService.on()) {
               what.with(h);
            }
         });
      }
   }

   /** d down, m moves, u up; x and y from 0 to 1 over the whole screen as it is held now. */
   static void touch(String kind, float x, float y) {
      run(h -> {
         Point p = ShareService.screen(h);
         float px = Math.max(0.0F, Math.min(1.0F, x)) * (p.x - 1);
         float py = Math.max(0.0F, Math.min(1.0F, y)) * (p.y - 1);
         switch (kind) {
            case "d" -> h.down(px, py);
            case "m" -> h.move(px, py);
            case "u" -> h.lift(px, py);
            default -> {
            }
         }
      });
   }

   static void wheel(float x, float y, float by) {
      run(h -> h.roll(x, y, by));
   }

   static void press(String key) {
      run(h -> h.key(key));
   }

   static void write(String text) {
      run(h -> h.insert(text));
   }

   @Override
   protected void onServiceConnected() {
      now = this;
      ShareService.Sink s = ShareService.sink;
      if (s != null) {
         s.sharing(ShareService.on());
      }
   }

   @Override
   public void onDestroy() {
      if (now == this) {
         now = null;
      }

      super.onDestroy();
   }

   @Override
   public boolean onUnbind(android.content.Intent intent) {
      now = null;
      ShareService.Sink s = ShareService.sink;
      if (s != null) {
         s.sharing(ShareService.on());
      }

      return super.onUnbind(intent);
   }

   @Override
   public void onAccessibilityEvent(AccessibilityEvent e) {
      // Nothing that happens on the phone is looked at.
   }

   @Override
   public void onInterrupt() {
      this.stroke = null;
      this.flying = false;
      this.next = false;
   }

   // ------------------------------------------------------------ the finger

   private void down(float px, float py) {
      if (this.stroke != null) {
         this.up = true;
         this.next = true;
         this.nextUp = false;
         this.nextX = px;
         this.nextY = py;
         this.go();
         return;
      }

      this.x = this.toX = px;
      this.y = this.toY = py;
      this.up = false;
      Path p = new Path();
      p.moveTo(px, py);
      this.send(new StrokeDescription(p, 0L, 10L, true));
   }

   private void move(float px, float py) {
      if (this.next) {
         this.nextX = px;
         this.nextY = py;
      } else if (this.stroke != null) {
         this.toX = px;
         this.toY = py;
         this.go();
      }
   }

   private void lift(float px, float py) {
      if (this.next) {
         this.nextUp = true;
      } else if (this.stroke != null) {
         this.toX = px;
         this.toY = py;
         this.up = true;
         this.go();
      }
   }

   /** The next piece of the way, as soon as Android is done with the last: as long as the finger took for it, so a push stays a push. */
   private void go() {
      if (this.flying || this.stroke == null || !this.up && this.toX == this.x && this.toY == this.y) {
         return;
      }

      Path p = new Path();
      p.moveTo(this.x, this.y);
      if (this.toX != this.x || this.toY != this.y) {
         p.lineTo(this.toX, this.toY);
      }

      long took = Math.max(8L, Math.min(40L, SystemClock.uptimeMillis() - this.sentAt));
      this.x = this.toX;
      this.y = this.toY;
      this.send(this.stroke.continueStroke(p, 0L, took, !this.up));
   }

   private void send(StrokeDescription s) {
      this.stroke = s;
      this.flying = true;
      this.sentAt = SystemClock.uptimeMillis();
      boolean ok = this.dispatchGesture(new GestureDescription.Builder().addStroke(s).build(), new GestureResultCallback() {
         @Override
         public void onCompleted(GestureDescription g) {
            HandService.this.sent(s, true);
         }

         @Override
         public void onCancelled(GestureDescription g) {
            HandService.this.sent(s, false);
         }
      }, this.main);
      if (!ok) {
         this.sent(s, false);
      }
   }

   private void sent(StrokeDescription s, boolean ok) {
      if (s != this.stroke) {
         return;
      }

      this.flying = false;
      if (ok && s.willContinue()) {
         this.go();
         return;
      }

      // Over, or somebody touched the real screen meanwhile.
      this.stroke = null;
      if (this.next) {
         this.next = false;
         boolean over = this.nextUp;
         this.down(this.nextX, this.nextY);
         if (over) {
            this.lift(this.nextX, this.nextY);
         }
      }
   }

   private void roll(float fx, float fy, float by) {
      if (this.stroke != null) {
         return;
      }

      Point p = ShareService.screen(this);
      float px = Math.max(0.02F, Math.min(0.98F, fx)) * p.x;
      float from = Math.max(0.2F, Math.min(0.8F, fy)) * p.y;
      float to = Math.max(0.05F * p.y, Math.min(0.95F * p.y, from + Math.max(-3.0F, Math.min(3.0F, by)) * 0.12F * p.y));
      Path way = new Path();
      way.moveTo(px, from);
      way.lineTo(px, to);
      this.send(new StrokeDescription(way, 0L, 90L, false));
   }

   // ------------------------------------------------------------ keys and text

   private void key(String key) {
      switch (key) {
         case "back" -> this.performGlobalAction(GLOBAL_ACTION_BACK);
         case "home" -> this.performGlobalAction(GLOBAL_ACTION_HOME);
         case "recents" -> this.performGlobalAction(GLOBAL_ACTION_RECENTS);
         case "notifications" -> this.performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
         case "backspace" -> this.backspace();
         case "enter" -> this.enter();
         case "left" -> this.code(KeyEvent.KEYCODE_DPAD_LEFT);
         case "right" -> this.code(KeyEvent.KEYCODE_DPAD_RIGHT);
         default -> {
         }
      }
   }

   /** Android 13 and later say when a field is written in. Only that is passed on, not what is in it. */
   private static final class Line extends InputMethod {
      Line(AccessibilityService s) {
         super(s);
      }

      @Override
      public void onStartInput(EditorInfo e, boolean again) {
         tell(e.inputType != 0);
      }

      @Override
      public void onFinishInput() {
         tell(false);
      }

      private static void tell(boolean on) {
         ShareService.Sink s = ShareService.sink;
         if (s != null) {
            s.typing(on);
         }
      }
   }

   @Override
   public InputMethod onCreateInputMethod() {
      return new Line(this);
   }

   /** From Android 13 on a service like this one may write as a keyboard does. */
   private InputMethod.AccessibilityInputConnection line() {
      InputMethod m = Build.VERSION.SDK_INT >= 33 ? this.getInputMethod() : null;
      return m == null || !m.getCurrentInputStarted() ? null : m.getCurrentInputConnection();
   }

   private boolean code(int code) {
      if (Build.VERSION.SDK_INT >= 33) {
         InputMethod.AccessibilityInputConnection c = this.line();
         if (c != null) {
            long t = SystemClock.uptimeMillis();
            c.sendKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0));
            c.sendKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_UP, code, 0));
            return true;
         }
      }

      return false;
   }

   private void insert(String text) {
      if (Build.VERSION.SDK_INT >= 33) {
         InputMethod.AccessibilityInputConnection c = this.line();
         if (c != null) {
            c.commitText(text, 1, null);
            return;
         }
      }

      this.change(text, false);
   }

   private void backspace() {
      if (!this.code(KeyEvent.KEYCODE_DEL)) {
         this.change("", true);
      }
   }

   private void enter() {
      if (Build.VERSION.SDK_INT >= 33) {
         InputMethod.AccessibilityInputConnection c = this.line();
         EditorInfo e = c == null ? null : this.getInputMethod().getCurrentInputEditorInfo();
         if (e != null) {
            int action = e.imeOptions & EditorInfo.IME_MASK_ACTION;
            // "Search" and "Send" are what Enter means there; in a text of several lines it is a new line.
            if ((e.imeOptions & EditorInfo.IME_FLAG_NO_ENTER_ACTION) == 0 && action != EditorInfo.IME_ACTION_NONE && action != EditorInfo.IME_ACTION_UNSPECIFIED) {
               c.performEditorAction(action);
            } else {
               this.code(KeyEvent.KEYCODE_ENTER);
            }

            return;
         }
      }

      AccessibilityNodeInfo n = this.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
      if (n != null && (Build.VERSION.SDK_INT < 30 || !n.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId()))) {
         this.change("\n", false);
      }
   }

   /** Older phones: the whole text of the field anew, with the change in it. Passwords can't be read, so they can only be written at once. */
   private void change(String text, boolean delete) {
      AccessibilityNodeInfo n = this.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
      if (n == null || !n.isEditable()) {
         return;
      }

      String was = n.getText() == null || n.isShowingHintText() ? "" : n.getText().toString();
      int a = n.getTextSelectionStart();
      int b = n.getTextSelectionEnd();
      if (a < 0 || b < 0 || a > was.length() || b > was.length()) {
         a = b = was.length();
      }

      int from = Math.min(a, b);
      int to = Math.max(a, b);
      if (delete && from == to) {
         if (from == 0) {
            return;
         }

         from = was.offsetByCodePoints(from, -1);
      }

      Bundle set = new Bundle();
      set.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, was.substring(0, from) + text + was.substring(to));
      n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, set);
      Bundle at = new Bundle();
      at.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, from + text.length());
      at.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, from + text.length());
      n.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, at);
   }
}
