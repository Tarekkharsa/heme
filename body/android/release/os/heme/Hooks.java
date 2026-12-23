package os.heme;

import android.content.Intent;

/** The app people get has no hooks. Its debug twin has a class of the same name, for the tests. */
final class Hooks {
    static void handle(Intent i, Core core, Screen screen) { }
}
