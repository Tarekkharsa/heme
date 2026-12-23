package os.heme;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Android's alarm clock, the two buttons of a notification, a restart of the phone, and a clock that was set. */
public final class Alarm extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String what = i.getAction() == null ? "" : i.getAction(), name = i.getData() == null ? "" : i.getData().getSchemeSpecificPart();
        PendingResult wait = goAsync();
        boolean said = Rings.DONE.equals(what) || Rings.LATER.equals(what);
        // Off the main thread, which has to show the card meanwhile. The sound comes first, and never waits for the kernel.
        new Thread(() -> {
            try {
                if (said) Rings.answer(c, Rings.DONE.equals(what), name);
                else if (Rings.QUIET.equals(what)) Rings.quiet(c);
                else Rings.call(c, 0);
            } finally {
                if (said || Rings.RING.equals(what) || Rings.QUIET.equals(what)) Core.of(c).visit(wait::finish); else wait.finish();
            }
        }, "alarm").start();
    }
}
