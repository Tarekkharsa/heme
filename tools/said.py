#!/usr/bin/env python3
"""Writes the table of everyday sentences, core/said_table.blood, from rows written as people write them.

    python3 tools/said.py            writes core/said_table.blood
    python3 tools/said.py --check    fails when the file isn't as this would write it

Each row is KEY, then the ways to say it in English, Arabic, German, French, Spanish, with "|" between two
ways. A star stands for what the sentence is about: the thing, the person, what to write. Letters before a
star are written onto the word ("ب*"). core/said.blood says what each row is for. A sixth language is one
more column here and its two letters in core/words.blood.

The kernel compares letters without their marks and word by word (`said_words` in core/said.blood), so
the table is kept that way: this folds it, takes "l'horloge" apart as the kernel does, and drops what became
the same. A kernel test reads every way back through `said_words`.
"""
import os, sys

ROWS = [
    # Words around a sentence that change nothing.
    ("please", "please|pls|heme|hey|thanks|thank you", "من فضلك|لو سمحت|رجاء|أرجوك", "bitte|danke", "s'il te plaît|s'il vous plaît|stp|svp|merci", "por favor|porfa|gracias"),
    ("ask", "can you|could you|would you|will you|i want to|i would like to|i'd like to|i want you to|i need to|let me|can i|could i",
     "هل يمكنك أن|هل يمكنك|ممكن أن|ممكن|أريد أن|أريد|أود أن", "kannst du|könntest du|können sie|könnten sie|können wir|koennen wir|ich möchte|ich moechte|ich will|ich würde gern|ich würde gerne",
     "peux-tu|pouvez-vous|pourrais-tu|je veux|je voudrais|j'aimerais|est-ce que tu peux", "puedes|puede|podrías|podría|quiero|quisiera|me gustaría"),
    # Words in the name of a thing that don't name it.
    ("small", "the|my|our|this|that|your", "هذا|هذه|تلك|ذلك", "der|die|das|den|dem|des|mein|meine|meinen|meiner|meinem|unser|unsere|unseren|unserer|dieser|diese|dieses|diesen",
     "le|la|les|l'|mon|ma|mes|notre|nos|ce|cet|cette|ces|de|des|du|d'|au|aux", "el|los|las|mi|mis|nuestro|nuestra|nuestros|nuestras|este|esta|ese|esa|del|al"),
    ("list", "list|lists|widget|app|page|thing|panel|program", "قائمة|قائمتي|لائحة", "liste|listen|zettel", "liste|listes", "lista|listas"),
    ("this", "this|it|that|this one|that one", "هذا|هذه|هذي", "das|dies|dieses|das hier|es", "ça|ceci|cela|celui-ci", "esto|eso"),
    # After a name these change nothing: "where is my list now", "wer sieht die Liste auch".
    ("tail", "any more|anymore|any longer|now|again|too|as well", "بعد الآن|الآن|أيضا", "nicht mehr|jetzt|wieder|auch", "plus|maintenant|aussi|encore", "más|ya|ahora|también|otra vez"),
    # With one of these first or last, somebody wants a new one made.
    ("new", "a|an|another|new|some|more", "جديد|جديدة|آخر|أخرى", "ein|eine|einen|einem|noch|neue|neuen|neues|neuer", "un|une|nouveau|nouvelle|autre", "un|una|otro|otra|nuevo|nueva"),
    # And with one of these anywhere, a second one like the one that is there.
    ("one.more", "another|second|extra|one more|two", "آخر|أخرى|ثاني|ثانية|إضافي|إضافية", "noch|weitere|weiteren|weiterer|weiteres|zweite|zweiten|zweiter|zweites|zwei", "autre|deuxième|second|seconde|deux", "otro|otra|segundo|segunda|dos"),
    # Things that are there already. A star is the thing.
    ("where", "where is *|where's *|where are *|where did i put *|where did * go|where is * now|i lost *|i can't find *|i cannot find *|i can't see *|what happened to *|* is gone",
     "أين *|وين *|فين *|أين ذهب *|أين ذهبت *|لا أجد *|أضعت *", "wo ist *|wo sind *|wo war *|wo finde ich *|ich finde * nicht|ich kann * nicht finden|ich sehe * nicht|wo habe ich * hingelegt|wo ist * hin",
     "où est *|où sont *|où se trouve *|où ai-je mis *|je ne trouve pas *|je ne trouve plus *|j'ai perdu *", "dónde está *|dónde están *|dónde puse *|no encuentro *|he perdido *|perdí *"),
    ("show", "show *|show me *|show * again|show me * again|bring back *|bring * back|bring *|get * back|get back *|get *|find *|find me *|open *|go to *|take me to *|put * back|put back *|see *|i want * back|my *|the *",
     "أرني *|أريني *|اعرض *|أظهر *|افتح *|أعد *|أرجع *|أرى *", "zeig *|zeige *|zeig mir *|zeige mir *|zeig mir mal *|öffne *|mach * auf|hol * zurück|bring * zurück|such *|suche *|* zeigen|* öffnen|* sehen|mein *|meine *|die *|der *|das *",
     "montre *|montre-moi *|montrez-moi *|ouvre *|affiche *|voir *|retrouve *|cherche *|ramène *|ma *|mon *|mes *|la *|le *|les *", "muestra *|muéstrame *|enséñame *|abre *|ver *|busca *|encuentra *|trae *|mi *|mis *|la *|el *|los *|las *"),
    ("away", "put away *|put * away|hide *|close *|take away *|take * away|take * off|take off *|take * off the screen|take * from the screen|clear away *|clear * away|put * aside|remove * from the screen|get * off the screen",
     "أخف *|أغلق *|أبعد *|أزل * من الشاشة|ضع * جانبا", "räum * weg|räume * weg|versteck *|verstecke *|schließ *|schließe *|mach * zu|nimm * weg|nimm * runter|leg * weg|tu * weg|* wegräumen|* schließen|* verstecken|* zumachen|* wegnehmen",
     "range *|cache *|ferme *|enlève *|enlève * de l'écran|retire *|masque *", "guarda *|esconde *|oculta *|cierra *|quita *|aparta *|quita * de la pantalla"),
    ("delete", "delete *|remove *|throw away *|throw * away|throw out *|throw * out|get rid of *|erase *|trash *|i don't need *|i don't need * any more|i don't need * anymore|i do not need *|i don't want *|i don't want * any more|i don't want * anymore",
     "احذف *|امسح *|امح *|أزل *|لا أريد *|لا أحتاج *", "lösch *|lösche *|entfern *|entferne *|wirf * weg|schmeiß * weg|* löschen|* entfernen|* wegwerfen|ich brauche * nicht mehr|ich will * nicht mehr|* kann weg",
     "supprime *|supprimer *|efface *|effacer *|jette *|je n'ai plus besoin *|je ne veux plus *", "borra *|borrar *|elimina *|eliminar *|tira *|suprime *|ya no necesito *|no necesito *|ya no quiero *"),
    # Writing on a list: what, and on which one.
    ("add", "add * to *|add * on *|add * onto *|put * on *|put * onto *|put * in *|write * on *|write * in *",
     "أضف * إلى *|أضف * ل*|أضف * في *|أضف * على *|اكتب * في *|اكتب * على *|ضع * في *|ضع * على *|زد * إلى *|زد * على *",
     "füge * zu * hinzu|füge * zur * hinzu|füge * zum * hinzu|füg * zu * hinzu|füg * zur * hinzu|setz * auf *|setze * auf *|schreib * auf *|schreibe * auf *|schreib * in *|pack * auf *|tu * auf *|* auf * schreiben|* auf * setzen|* zu * hinzufügen|* zur * hinzufügen",
     "ajoute * à *|ajoute * au *|ajoute * aux *|ajoute * sur *|ajoute * dans *|ajouter * à *|ajoutez * à *|mets * sur *|mets * dans *|écris * sur *|écris * dans *|rajoute * à *|rajoute * sur *",
     "añade * a *|añade * al *|añade * en *|agrega * a *|agrega * al *|agrega * en *|pon * en *|escribe * en *|anota * en *|añadir * a *"),
    # The same when only one list can be meant.
    ("put", "add *|add * too|add * as well|add * to it|put * on it|write * on it", "أضف *|زد *|أضف * أيضا|أضف * إليها", "füge * hinzu|füg * hinzu|* hinzufügen|schreib * dazu|schreib * auf|schreibe * auf|setz * drauf|setz * dazu",
     "ajoute *|ajouter *|ajoutez *|rajoute *|ajoute * aussi|mets * dessus", "añade *|añadir *|agrega *|agregar *|añade * también|pon * también"),
    # One thing for another person: the thing, then who.
    ("share", "share * with *|share *", "شارك * مع *|شاركي * مع *|شارك *|شاركي *|مشاركة * مع *|مشاركة *|أشارك * مع *|أشارك *", "teile * mit *|teil * mit *|teile *|teil *|* mit * teilen|* teilen",
     "partage * avec *|partager * avec *|partage *|partager *", "comparte * con *|compartir * con *|comparte *|compartir *"),
    ("unshare", "stop sharing * with *|stop sharing *|stop sharing * any more|don't share * with *|don't share *|do not share *|don't share * any more|don't share * anymore|unshare *|no longer share *|stop to share *|share * no longer|i don't want to share *|i do not want to share *",
     "أوقف مشاركة * مع *|أوقف مشاركة *|توقف عن مشاركة *|لا تشارك *|لا تشارك * بعد الآن|لا أريد مشاركة *",
     "teile * nicht mehr mit *|teile * nicht mehr|teil * nicht mehr|* nicht mehr mit * teilen|* nicht mehr teilen|höre auf * zu teilen|hör auf * zu teilen|hoere auf * zu teilen|beende das teilen von *",
     "arrête de partager * avec *|arrête de partager *|ne partage plus * avec *|ne partage plus *|ne plus partager *|je ne veux plus partager *",
     "deja de compartir * con *|deja de compartir *|dejar de compartir *|no compartas * con *|no compartas *|no compartas más *|no compartir *|ya no quiero compartir *"),
    ("sees", "who sees *|who can see *|who else sees *|who else can see *|who has *|who else has *|who gets *|who can change *|who sees * too|who can see * too|who sees * as well|who is * shared with|who do i share * with|with whom do i share *|with whom is * shared|is * shared|is * shared with anybody|is * shared with anyone",
     "من يرى *|من يشاهد *|من يستطيع رؤية *|من لديه *|من يرى * أيضا|مع من أشارك *", "wer sieht *|wer hat *|wer kann * sehen|wer sieht * auch|wer kann *|mit wem teile ich *|mit wem ist * geteilt|ist * geteilt",
     "qui voit *|qui peut voir *|qui a *|qui voit * aussi|avec qui je partage *|avec qui est partagé *|avec qui est partagée *", "quién ve *|quién puede ver *|quién tiene *|quién ve * también|con quién comparto *"),
    ("shared", "what do i share|what is shared|what am i sharing|what have i shared|what do i share with others|what do others see|shared things", "ماذا أشارك", "was teile ich|was ist geteilt",
     "qu'est-ce que je partage|que partage-je", "qué comparto|qué está compartido"),
    # The telephone of the device: who.
    ("call", "call *|phone *|dial *|telephone *|give * a call|give a call to *|how do i call *|how can i call *|how do i phone *",
     "اتصل ب*|اتصل ب *|اتصل على *|اتصلي ب*|كلم *|كلمي *|كيف أتصل ب*|الاتصال ب*", "ruf * an|rufe * an|ruf *|rufe *|* anrufen|wie rufe ich * an",
     "appelle *|appeler *|appelez *|téléphone à *|comment appeler *", "llama a *|llama al *|llamar a *|llama *|llamar *|cómo llamo a *"),
    # Whole sentences.
    ("help", "help|help me|i don't know what i'm doing|i don't know what i am doing|what does this button do|what does this do|what do these buttons do|what are these buttons|explain how this works|explain how it works|explain how heme works|explain this to me|explain heme|i need help|what can you do|what can you do for me|what do you do|what can i do|what can i do here|what can i say|what can i ask|what can i type|how does this work|how does it work|how do i use this|how do i use it|how do i start|hlep|hepl|hekp|helpp|heelp|i am lost|i'm lost|i'm stuck|i am stuck|i don't know what to do|i don't understand|i do not understand|i don't understand this|i don't get it|what is this|what do i do|what do i do now|what now|what|huh|what should i do|what should i do now|show me what you can do|show me what you do|give me some ideas|give me ideas|any ideas|some ideas|what do you suggest|suggest something|where do i start|how do i begin|how do i use you|teach me|explain|explain this|what does that mean|what does this mean|i don't get it",
     "مساعدة|ساعدني|شو بتقدر تعمل|شو بتعمل|شو تقدر تسوي|ايش تقدر تسوي|وش تقدر تسوي|شو فيك تعمل|ماذا تستطيع أن تفعل|ماذا يمكنك أن تفعل|كيف يعمل هذا|لا أفهم|لم أفهم|ماذا أفعل|ماذا أقول|ما هذا",
     "hilfe|hilf mir|ich brauche hilfe|was können sie|was können sie tun|was können sie machen|was kann man hier machen|was kannst du|was kannst du tun|was kannst du machen|was kann ich tun|was kann ich sagen|was kann ich hier machen|wie geht das|wie funktioniert das|ich verstehe das nicht|ich verstehe nicht|ich verstehe es nicht|ich weiß nicht weiter|was ist das|was nun|was jetzt",
     "aide|aide-moi|aidez-moi|qu'est-ce que je peux faire|qu'est-ce que vous pouvez faire|tu sais faire quoi|tu fais quoi|à l'aide|j'ai besoin d'aide|que peux-tu faire|que pouvez-vous faire|qu'est-ce que tu peux faire|que puis-je dire|que puis-je faire|comment ça marche|je ne comprends pas|je comprends pas|je suis perdu|je suis perdue|c'est quoi",
     "ayuda|ayúdame|necesito ayuda|qué sabes hacer|qué sabe hacer|qué haces|qué puedes hacer|qué puede hacer|qué puedo hacer|qué puedo decir|cómo funciona|cómo funciona esto|no entiendo|no lo entiendo|estoy perdido|estoy perdida|qué es esto"),
    ("undo", "undo|make it go back|how do i make it go back|how do i undo that|how do i undo it|how do i undo|i pressed the wrong thing|i pressed the wrong button|i pressed something wrong|wrong button|i didn't mean to do that|undo that|undo this|undo it|undo the last thing|take that back|take it back|put it back|bring it back|get it back|that was a mistake|that was wrong|i made a mistake|i didn't mean that|i did not mean that|i didn't want that|oops",
     "تراجع|تراجع عن ذلك|كان ذلك خطأ", "rückgängig|rückgängig machen|mach das rückgängig|das war falsch|das war ein fehler", "annuler|annule ça|annule|c'était une erreur", "deshacer|deshaz eso|deshaz|fue un error"),
    ("past", "what happened|what happened today|what happened yesterday|what did i do|what did i do today|what did i do yesterday|what have i done|go back in time|show me what happened|show me yesterday",
     "ماذا حدث|ماذا حدث اليوم", "was ist passiert|was ist heute passiert", "que s'est-il passé|que s'est-il passé aujourd'hui", "qué pasó|qué ha pasado hoy"),
    # The last answer was not what the person meant.
    ("wrong", "that's wrong|that is wrong|no that's wrong|no that is wrong|that's not what i meant|that is not what i meant|no that's not what i meant|not what i meant|that's not right|that is not right|no that's not right|wrong|no wrong|that's wrong heme|you got it wrong|you got that wrong|that's not it|no that's not it|not that|no not that|that's not what i asked|that's not what i asked for|not what i asked for|that's not what i wanted|not what i wanted|you misunderstood|you misunderstood me|you didn't understand me|that's not what i said|i didn't say that|i did not mean that|i didn't mean that",
     "هذا خطأ|مو هذا اللي قصدته|مش هذا اللي قصدته|مو هيك|مش هيك|مو هذا اللي بدي ياه|مش هذا اللي بدي ياه|خطأ|غلط|هذا غلط|مش هذا|ليس هذا|لا ليس هذا|لم أقصد هذا|ما قصدت هذا|ما قصدت هيك|مو هذا|فهمتني غلط", "das ist falsch|nein das meinte ich nicht|falsch verstanden|falsch|nein das ist falsch|das meinte ich nicht|das habe ich nicht gemeint|nicht das|nein nicht das|so war das nicht gemeint|das ist nicht richtig|sie haben mich falsch verstanden|das wollte ich nicht", "c'est faux|c'est pas ce que je voulais|c'est pas ce que je voulais dire|c'est pas ça|t'as mal compris|tu as mal compris|faux|non c'est faux|ce n'est pas ce que je voulais dire|ce n'est pas ça|pas ça|non pas ça|vous avez mal compris|ce n'est pas ce que je voulais|je n'ai pas dit ça", "eso está mal|está mal|no eso está mal|no es lo que quería decir|no es eso|eso no|no eso no|me entendió mal|no es lo que quería|yo no dije eso"),
    # The thing in front, its word written onto the verb: "enlève-la", "quítalo", "شيلها", "weg damit".
    ("delete.it", "delete it|delete this|remove it|remove this|get rid of it|throw it away",
     "احذفها|احذفه|امسحها|امسحه|شيلها|شيله|شيلو|ازلها|ازله", "lösch sie|lösche sie|lösch ihn|lösche ihn|lösch es|lösche es|weg damit|entfern sie|entferne sie|entfern ihn|entferne ihn|entfern das|entferne das|das kann weg|kann weg|wirf sie weg|wirf ihn weg",
     "supprime-la|supprime-le|supprime la|supprime le|efface-la|efface-le|enlève-la|enlève-le|enlève la|enlève le|enlève ça|retire-la|retire-le|jette-la|jette-le", "bórralo|bórrala|borralo|borrala|elimínalo|elimínala|quítalo|quítala|quitalo|quitala|tíralo|tírala|quita eso|borra eso"),
    ("away.it", "close it|close this|hide it|hide this|put it away|put this away",
     "سكرها|سكره|سكرو|اغلقها|اغلقه|خبيها|خبيه|اخفها|اخفه", "mach sie zu|mach ihn zu|mach es zu|schließ sie|schließe sie|schließ ihn|schließe ihn|schließ es|schließe es|räum sie weg|räum ihn weg|räum es weg|versteck sie|versteck ihn|versteck es",
     "ferme-la|ferme-le|ferme la|ferme le|range-la|range-le|cache-la|cache-le", "ciérralo|ciérrala|cierralo|cierrala|ciérrelo|guárdalo|guárdala|escóndelo|escóndela|ocúltalo|ocúltala"),
    # Every thing on the screen at once.
    ("away.all", "clear the screen|clear my screen|clean the screen|empty the screen|close everything|close all|close all of them|close all windows|close it all|hide everything|hide all|put everything away|put it all away|put all away|take everything away|take everything off the screen|remove everything from the screen|clear everything off the screen",
     "امسح الشاشة|نظف الشاشة|أغلق كل شيء|سكر كل شي|أخف كل شيء|أبعد كل شيء", "bildschirm leeren|alles schließen|alles zumachen|alles wegräumen|räum alles weg|alles weg|alles ausblenden", "vide l'écran|vider l'écran|ferme tout|fermer tout|range tout|ranger tout|cache tout", "limpia la pantalla|limpiar la pantalla|cierra todo|cerrar todo|guarda todo|quita todo|oculta todo"),
    ("devices", "my devices|your devices|devices|invite my phone|invite my tablet|invite my computer|invite my laptop|invite my watch|invite a device|invite another device|add my laptop|connect my laptop|show my devices|show me my devices|where are my devices|add a device|add another device|add my phone|add my watch|add my computer|add my tablet|connect a device|connect another device|connect my phone|connect my watch|connect my computer|connect my tablet|how do i connect my phone|how can i connect my phone|how do i add my phone|how do i connect a device|how do i add a device|how do i connect another device|how do i use this on my phone|how do i get this on my phone|use heme on my phone|put heme on my phone|heme on my phone",
     "أجهزتي|أضف جهازا|أضف هاتفي", "meine geräte|ein gerät hinzufügen|gerät hinzufügen|füge ein gerät hinzu|mein handy hinzufügen", "mes appareils|ajouter un appareil|ajoute un appareil|ajouter mon téléphone", "mis dispositivos|añadir un dispositivo|añade un dispositivo|añadir mi teléfono"),
    ("back", "go back|back|go home|home|start over|start again|go to the start|back to the start|go back to the start|take me back|take me home|get me out of here|close this|how do i go back|how do i get back|how do i get out of this|how do i leave this|how do i close this",
     "ارجع|رجوع|عودة|العودة|ارجع للبداية|البداية|الرئيسية|كيف أرجع", "zurück|geh zurück|gehe zurück|zurück zum anfang|zum anfang|startseite|wie komme ich zurück|wie komme ich hier raus",
     "retour|reviens|revenir|retourne|retour au début|au début|accueil|comment revenir|comment je reviens", "atrás|volver|vuelve|regresar|regresa|volver al inicio|al inicio|inicio|cómo vuelvo|cómo regreso"),
    ("all", "show me everything|show everything|show me everything i have|show me all|show all|show all my things|show me my things|my things|everything|what do i have|what do i have here|what is here|what's here|what have i got|what have i made|list everything|list my things|all my things|show me what i have|where are my things|where is everything",
     "أرني كل شيء|اعرض كل شيء|كل شيء|أشيائي|ماذا لدي|ماذا عندي|أين أشيائي", "zeig mir alles|zeig alles|zeige mir alles|alles|alles zeigen|meine sachen|zeig mir meine sachen|was habe ich|was habe ich hier|was ist hier|was gibt es hier|wo sind meine sachen",
     "montre-moi tout|montre tout|tout|tout afficher|mes affaires|mes choses|montre-moi mes affaires|qu'est-ce que j'ai|qu'ai-je ici|où sont mes affaires", "muéstrame todo|muestra todo|todo|mis cosas|muéstrame mis cosas|qué tengo|qué tengo aquí|qué hay aquí|dónde están mis cosas"),
    # What somebody asks whose device is new, broken or the only one. The answers are in tools/words.py.
    ("page", "open *|go to *|visit *|take me to *", "افتح *|اذهب إلى *", "öffne *|gehe zu *|geh zu *|geh auf *", "ouvre *|va sur *|aller sur *", "abre *|ve a *|ir a *"),
    ("music", "play music|play some music|play a song|play the radio|turn on the radio|music|put on some music|put on music", "شغل موسيقى|شغل أغنية|شغل الراديو|موسيقى",
     "spiel musik|spiele musik|musik abspielen|mach musik an|musik|spiel ein lied|radio an", "joue de la musique|mets de la musique|musique|mets la radio", "pon música|reproduce música|música|pon la radio"),
    ("copy", "back up my things|backup my things|back up|backup|back up everything|make a backup|make a copy of my things|save my things|save everything|are my things safe|is there a copy|is there a backup|do i have a backup|where is my backup|keep my things safe",
     "انسخ أشيائي|احفظ نسخة من أشيائي|اعمل نسخة من أشيائي|نسخة احتياطية|اعمل نسخة احتياطية|احفظ أشيائي|هل أشيائي آمنة", "sichere meine sachen|mach eine sicherung|sicherung|backup|mach ein backup|sind meine sachen sicher|gibt es eine kopie",
     "sauvegarde mes affaires|sauvegarde|fais une sauvegarde|faire une sauvegarde|mes affaires sont-elles en sécurité|y a-t-il une copie", "haz una copia de mis cosas|copia de seguridad|haz una copia de seguridad|guarda mis cosas|están seguras mis cosas|hay una copia"),
    ("moving", "how do i move to a new phone|move to a new phone|moving to a new phone|i have a new phone|i got a new phone|i bought a new phone|new phone|my new phone|how do i move to a new device|move to a new device|new device|i have a new computer|new computer|move my things to a new phone|how do i get my things on my new phone|switch to a new phone|transfer to a new phone",
     "كيف أنتقل إلى هاتف جديد|هاتف جديد|لدي هاتف جديد|اشتريت هاتفا جديدا|جهاز جديد|انقل أشيائي إلى هاتف جديد", "wie ziehe ich auf ein neues handy um|neues handy|ich habe ein neues handy|auf ein neues handy umziehen|neues gerät|ich habe einen neuen computer|wie bekomme ich meine sachen auf mein neues handy",
     "comment passer à un nouveau téléphone|nouveau téléphone|j'ai un nouveau téléphone|passer à un nouveau téléphone|nouvel appareil|j'ai un nouvel ordinateur", "cómo paso a un teléfono nuevo|teléfono nuevo|tengo un teléfono nuevo|nuevo teléfono|pasar a un teléfono nuevo|dispositivo nuevo|tengo un ordenador nuevo"),
    ("broke", "my phone broke|my phone is broken|my phone died|i broke my phone|my phone was stolen|my phone got stolen|my phone doesn't work|my phone fell in the water|my computer broke|my computer is broken|my tablet broke|my tablet is broken|my device broke|my device is broken|i lost my device",
     "هاتفي تعطل|هاتفي انكسر|تعطل هاتفي|ضاع هاتفي|هاتفي مكسور|انكسر هاتفي|سرق هاتفي|هاتفي لا يعمل|جهازي تعطل", "mein handy ist kaputt|mein handy ist kaputt gegangen|mein handy wurde gestohlen|mein handy geht nicht mehr|mein computer ist kaputt|mein tablet ist kaputt|mein gerät ist kaputt",
     "mon téléphone est cassé|j'ai cassé mon téléphone|on m'a volé mon téléphone|mon téléphone ne marche plus|mon ordinateur est cassé|ma tablette est cassée|mon appareil est cassé", "mi teléfono se rompió|mi teléfono está roto|se me rompió el teléfono|me robaron el teléfono|mi teléfono no funciona|mi ordenador está roto|mi tableta está rota|mi dispositivo está roto"),
    # The card that brings everything back, core/spare_desk.blood. These are whole sentences, heard before the rows above.
    ("card.make", "make me a card|make a card|make my card|make a card for my things|a card for my things|keep a copy of my things|keep a copy of everything|i want a card|make me a paper key|make a paper key|paper key|recovery card|make a recovery card|make me a new card|make a new card",
     "اصنع لي بطاقة|اعمل لي بطاقة|اعمل بطاقة|اصنع بطاقة|بطاقة لأشيائي|احتفظ بنسخة من أشيائي|بطاقة استرجاع|اعمل بطاقة جديدة|اصنع بطاقة جديدة", "mach mir eine karte|mach eine karte|erstelle eine karte|eine karte für meine sachen|karte für meine sachen|behalte eine kopie meiner sachen|bewahre eine kopie meiner sachen auf|wiederherstellungskarte|mach mir eine neue karte|mach eine neue karte",
     "fais-moi une carte|fais une carte|crée une carte|une carte pour mes affaires|garde une copie de mes affaires|carte de secours|fais-moi une nouvelle carte|fais une nouvelle carte", "hazme una tarjeta|haz una tarjeta|crea una tarjeta|una tarjeta para mis cosas|guarda una copia de mis cosas|tarjeta de recuperación|hazme una tarjeta nueva|haz una tarjeta nueva"),
    ("card.show", "show my card|show me my card|show the card|show me the card|show my card again|show the card again",
     "أرني بطاقتي|أرني البطاقة|اعرض بطاقتي|اعرض البطاقة", "zeig meine karte|zeige meine karte|zeig mir meine karte|zeige mir meine karte|meine karte zeigen",
     "montre ma carte|montre-moi ma carte|montrez-moi ma carte|affiche ma carte", "muestra mi tarjeta|muéstrame mi tarjeta|enséñame mi tarjeta"),
    ("card.put", "put my things here|put my things on this device|bring my things here|bring my things back|bring back my things|get my things back|i have a card|i have my card|use my card|restore my things|restore|restore from my card|restore everything",
     "ضع أشيائي هنا|أعد أشيائي|أرجع أشيائي|استرجع أشيائي|لدي بطاقة|عندي بطاقة|استعمل بطاقتي", "leg meine sachen hierher|lege meine sachen hierher|bring meine sachen hierher|hol meine sachen zurück|meine sachen hierher|ich habe eine karte|ich habe meine karte|meine sachen wiederherstellen|stelle meine sachen wieder her",
     "mets mes affaires ici|mettez mes affaires ici|ramène mes affaires|récupère mes affaires|j'ai une carte|j'ai ma carte|restaure mes affaires|utilise ma carte", "pon mis cosas aquí|ponga mis cosas aquí|trae mis cosas|recupera mis cosas|tengo una tarjeta|tengo mi tarjeta|restaura mis cosas|usa mi tarjeta"),
    ("card.forget", "forget the card|forget my card|forget card|throw away the card|delete the card|delete my card|remove the copy|delete the copy|delete my copy|delete my backup|stop keeping a copy|the card was stolen|my card was stolen|someone saw my card",
     "انس البطاقة|انس بطاقتي|احذف البطاقة|احذف بطاقتي|احذف النسخة|سرقت بطاقتي", "vergiss die karte|vergiss meine karte|lösche die karte|lösche meine karte|lösche die kopie|meine karte wurde gestohlen",
     "oublie la carte|oubliez la carte|oublie ma carte|supprime la carte|supprime ma carte|supprime la copie|on m'a volé ma carte", "olvida la tarjeta|olvide la tarjeta|olvida mi tarjeta|borra la tarjeta|borra mi tarjeta|borra la copia|me robaron la tarjeta"),
    ("card.age", "how old is my copy|how old is the copy|when was my copy made|when was the last copy|from when is my copy|is my copy fresh|how old is my backup|when was my last backup|is my card still good|does my card still work",
     "كم عمر نسختي|متى صنعت نسختي|متى كانت آخر نسخة|هل بطاقتي ما زالت تعمل", "wie alt ist meine kopie|von wann ist meine kopie|wann war die letzte kopie|wann wurde meine kopie gemacht|wie alt ist meine sicherung|geht meine karte noch",
     "de quand date ma copie|quel âge a ma copie|de quand est ma copie|quand a été faite ma copie|ma carte marche-t-elle encore", "de cuándo es mi copia|qué antigüedad tiene mi copia|cuándo se hizo mi copia|cuándo fue la última copia|funciona todavía mi tarjeta"),
    ("card.now", "copy my things now|make a copy now|copy now|copy everything now|update my copy|update the copy|back up now|backup now",
     "انسخ أشيائي الآن|اعمل نسخة الآن|حدث نسختي", "kopiere meine sachen jetzt|jetzt kopieren|mach jetzt eine kopie|kopie aktualisieren|aktualisiere meine kopie|jetzt sichern",
     "copie mes affaires maintenant|fais une copie maintenant|mets ma copie à jour|sauvegarde maintenant", "copia mis cosas ahora|haz una copia ahora|actualiza mi copia|copia ahora"),
    ("card.out", "take the lost device out|take the lost one out|take out the lost device|take my lost device out|remove the lost device|put the lost device out",
     "أخرج الجهاز المفقود|أزل الجهاز المفقود|أخرج الجهاز الضائع", "nimm das verlorene gerät heraus|verlorenes gerät entfernen|entferne das verlorene gerät|das verlorene gerät herausnehmen",
     "retire l'appareil perdu|enlève l'appareil perdu|retirer l'appareil perdu", "quita el dispositivo perdido|saca el dispositivo perdido|quitar el dispositivo perdido"),
    ("card.lose", "what if i lose my phone|what if my phone breaks|what if i lose this device|what if this device breaks|what happens if i lose my phone|what if my phone is stolen|what if i lose my computer|what if i lose everything|how do i keep my things safe|how do i keep my things safe if my phone breaks|how do i keep my things safe if i lose my phone|how do i keep my stuff safe if my phone breaks|how can i keep my things safe if my phone breaks|how do i back up my things|how do i back up my phone",
     "ماذا لو ضاع هاتفي|ماذا لو أضعت هاتفي|ماذا لو تعطل هاتفي|ماذا لو سرق هاتفي|ماذا لو ضاع هذا الجهاز|كيف أحفظ أشيائي إذا تعطل هاتفي|كيف أحمي أشيائي إذا تعطل هاتفي|كيف أحفظ أشيائي إذا ضاع هاتفي|كيف أحفظ نسخة من أشيائي", "was wenn ich mein handy verliere|was ist wenn ich mein handy verliere|was passiert wenn ich mein handy verliere|was wenn mein handy kaputt geht|was wenn mein handy gestohlen wird|was wenn ich dieses gerät verliere|wie schütze ich meine sachen wenn mein handy kaputt geht|wie bleiben meine sachen sicher wenn mein handy kaputt geht|wie sichere ich meine sachen",
     "et si je perds mon téléphone|que se passe-t-il si je perds mon téléphone|et si mon téléphone se casse|et si on me vole mon téléphone|et si je perds cet appareil|comment garder mes affaires si mon téléphone se casse|comment protéger mes affaires si mon téléphone casse|comment sauvegarder mes affaires", "qué pasa si pierdo mi teléfono|y si pierdo mi teléfono|qué pasa si se rompe mi teléfono|y si me roban el teléfono|qué pasa si pierdo este dispositivo|cómo protejo mis cosas si se rompe mi teléfono|cómo guardo mis cosas si se rompe mi teléfono|cómo hago una copia de mis cosas"),
    # Paper: a star is the thing to print. The sentences of print.this mean what is on the screen.
    ("print", "print out *|print * out|print me *|make a printout of *|print a copy of *|print *",
     "اطبع لي *|اطبعي *|اطبع *|طباعة *", "druck mir * aus|drucke mir * aus|drucke * aus|druck * aus|drucke *|druck *|* ausdrucken|* drucken",
     "imprime-moi *|imprimez *|imprimer *|imprime *", "imprímeme *|imprima *|imprimir *|imprime *"),
    ("print.this", "print|print it|print this|print that|print it out|print this out|print the screen|print this page|print what i see|printout",
     "اطبع|اطبعي|اطبعه|اطبعها|اطبع هذا|اطبع هذه|اطبع الشاشة|طباعة", "drucken|ausdrucken|drucke|druck|drucke das|druck das|drucke es|drucke das aus|druck das aus|drucke es aus|das drucken|das ausdrucken",
     "imprime|imprimer|imprimez|imprime ça|imprime cela|imprime-le|imprime-la|imprimer ça", "imprime|imprimir|imprima|imprímelo|imprímela|imprime esto|imprime eso|imprimir esto"),
    # Wishes that wait (core/waits.blood). "waits.them" counts only right after they were listed.
    ("waits", "what couldn't you do|what could you not do|what couldn't you do yet|what didn't you manage|what did you not manage|what wishes are waiting|what did i ask that you couldn't do|what you couldn't do",
     "ماذا لم تستطع أن تفعل|ما الذي لم تستطع فعله|ماذا لم تستطع|ما لم تستطع فعله", "was konntest du nicht|was konntest du nicht machen|was konntest du nicht tun|was hast du nicht geschafft",
     "qu'est-ce que tu n'as pas pu faire|qu'est-ce que tu n'as pas pu|ce que tu n'as pas pu faire", "qué no pudiste hacer|qué no has podido hacer|lo que no pudiste hacer"),
    ("waits.forget", "forget what you couldn't do|forget the wishes|forget those wishes|forget all the wishes|forget the waiting wishes",
     "انس ما لم تستطع فعله|انس الأمنيات|انس كل الأمنيات", "vergiss was du nicht konntest|vergiss die wünsche|vergiss alle wünsche",
     "oublie ce que tu n'as pas pu faire|oublie les souhaits|oublie tous les souhaits", "olvida lo que no pudiste hacer|olvida los deseos|olvida todos los deseos"),
    ("waits.yes", "yes|yes do it|do it|yes please|go ahead|ok do it", "نعم|نعم افعلها|افعلها|نعم من فضلك", "ja|ja mach es|mach es|ja bitte|ja mach", "oui|oui fais-le|fais-le|oui s'il te plaît|vas-y", "sí|sí hazlo|hazlo|sí por favor|adelante"),
    ("waits.no", "no|no forget it|forget it|no thanks|not now", "لا|لا انسها|انسها|لا شكرا|ليس الآن", "nein|nein vergiss es|vergiss es|nein danke|nicht jetzt", "non|non oublie|oublie|non merci|pas maintenant", "no|no olvídalo|olvídalo|no gracias|ahora no"),
    ("waits.them", "forget them|forget them all|forget all of them|forget it all", "انسها|انسها كلها|انسهم", "vergiss sie|vergiss sie alle|alle vergessen", "oublie-les|oublie-les tous|tout oublier", "olvídalos|olvídalos todos|olvidarlos"),
    # Lists and the calendar changed by words (core/list_words.blood, core/calendar_change.blood). A star is the thing on
    # the list, then the list; for the calendar what is planned.
    ("list.tick", "i watched *|we watched *|i've watched *|watched *|i finished *|finished *|i've finished *|i read *|i've read *|i bought *|i have bought *|i've bought *|we bought *|we have bought *|we've bought *|i got *|we got *|i've got *|bought *|tick off *|tick * off|tick *|check off *|check * off|cross off *|cross * off|mark off *|mark * off|mark * as done|mark * done|* is done|* are done|* is bought|* are bought|i did *|i have done *|i've done *|done *",
     "اشتريت *|اشترينا *|جبت *|جبنا *|أحضرت *|اشطب *|شطبت *|علم على *|ضع علامة على *|تم شراء *|عملت *",
     "ich habe * gekauft|ich hab * gekauft|wir haben * gekauft|* gekauft|* ist gekauft|* sind gekauft|hake * ab|hak * ab|* abhaken|streich * durch|streiche * durch|* ist erledigt|* sind erledigt|* erledigt|ich habe * erledigt",
     "j'ai acheté *|on a acheté *|nous avons acheté *|coche *|cocher *|raye *|barre *|* est acheté|* est achetée|* sont achetés|* sont achetées|* est fait|* est faite|j'ai fait *",
     "compré *|he comprado *|ya compré *|hemos comprado *|compramos *|marca *|tacha *|* está comprado|* está comprada|* están comprados|ya hice *|hice *|* está hecho"),
    ("list.tick.on", "tick * off *|cross * off *|check * off *|tick off * on *|cross off * on *|mark * as done on *|tick * on *",
     "اشطب * من *|علم على * في *|علم * في *",
     "hake * auf * ab|hak * auf * ab|streich * auf * durch|streiche * auf * durch|hake * in * ab",
     "coche * sur *|coche * dans *|raye * de *|barre * de *|raye * sur *",
     "marca * en *|tacha * de *|tacha * en *"),
    ("list.take", "remove * from *|delete * from *|take * off *|take * out of *|take * from *|erase * from *|get rid of * from *|get rid of * on *|drop * from *|scratch * from *",
     "احذف * من *|امسح * من *|أزل * من *|شيل * من *|اشطب * من *",
     "lösch * von *|lösche * von *|lösche * aus *|lösch * aus *|entferne * von *|entferne * aus *|nimm * von *|nimm * aus *|streich * von *|streiche * von *",
     "enlève * de *|retire * de *|supprime * de *|efface * de *|enlève * du *|retire * du *|supprime * du *|efface * du *|enlève * des *",
     "quita * de *|borra * de *|elimina * de *|saca * de *|quita * del *|borra * del *|elimina * del *|saca * del *"),
    # Words to be kept as they are, on the notes that are there.
    ("note.down", "write down that *|write down *|note down that *|note down *|jot down that *|jot down *|make a note that *|make a note of *|take a note that *|write this down *|note that *",
     "اكتب أن *|اكتب ملاحظة *|سجل أن *|سجل ملاحظة *|دوّن أن *|دوّن *",
     "schreib auf dass *|schreibe auf dass *|schreib dir auf dass *|schreib * auf|notiere dass *|notier dass *|notiere *|notier *|halte fest dass *",
     "note que *|notez que *|écris que *|prends note que *|prends note de *",
     "apunta que *|anota que *|anota *|apunta *|escribe que *|toma nota de que *"),
    # A wish that begins with its kind and a colon, "a note: the key is under the pot", is that kind.
    ("note.named", "note|a note|new note|a new note|my note", "ملاحظة|ملاحظة جديدة|ملاحظه|مذكرة", "notiz|eine notiz|neue notiz|eine neue notiz|meine notiz",
     "note|une note|nouvelle note|une nouvelle note|ma note", "nota|una nota|nueva nota|una nueva nota|mi nota"),
    # What stands on it, to be told: "what is on the shopping list".
    ("list.what", "what is on *|what's on *|whats on *|what is still on *|what's still on *|what is left on *|what's left on *|what do i have on *|what do we have on *|read * to me|read me *|read out *|read *|tell me what is on *|tell me what's on *",
     "ماذا في *|ما الموجود في *|ماذا يوجد في *|ما في *|وش في *|شو في *|ايش في *|اقرأ *|اقرأ لي *",
     "was steht auf *|was steht noch auf *|was ist auf *|was ist noch auf *|lies * vor|lies mir * vor|was habe ich auf *",
     "qu'est-ce qu'il y a sur *|qu'est-ce qu'il reste sur *|qu'y a-t-il sur *|il y a quoi sur *|que reste-t-il sur *|lis *|lis-moi *",
     "qué hay en *|qué queda en *|qué tengo en *|qué falta en *|léeme *|lee *"),
    ("list.buy.ask", "what do i need to buy|what do we need to buy|what do i have to buy|what do we have to buy|what should i buy|what should we buy|what do i need to get|what do we need to get|what do i need from the shop|what do we need from the shop|what do i need from the store|what do we need from the store|what do i need from the supermarket|what is left to buy|what's left to buy|what do i still need to buy|what do we still need to buy|what do i need to buy today|what groceries do i need|what shopping do i need",
     "ماذا أحتاج أن أشتري|ماذا يجب أن أشتري|ماذا نشتري|ماذا أشتري|ماذا علي أن أشتري|ماذا نحتاج من السوق|شو لازم نشتري|ايش لازم أشتري",
     "was muss ich einkaufen|was müssen wir einkaufen|was muss ich kaufen|was müssen wir kaufen|was muss ich noch kaufen|was müssen wir noch kaufen|was muss ich noch einkaufen|was brauchen wir|was brauchen wir noch|was soll ich einkaufen|was soll ich kaufen",
     "qu'est-ce que je dois acheter|qu'est-ce qu'on doit acheter|que dois-je acheter|que faut-il acheter|qu'est-ce qu'il faut acheter|qu'est-ce qu'il reste à acheter|il faut acheter quoi",
     "qué tengo que comprar|qué tenemos que comprar|qué hay que comprar|qué necesito comprar|qué necesitamos comprar|qué falta comprar|qué debo comprar|qué me falta comprar"),
    ("list.empty", "empty *|empty out *|clear *|clear out *|clear everything on *|clear everything from *|clear all of *|wipe *|delete everything on *|delete everything from *|remove everything from *|remove everything on *|start * again|start * over",
     "أفرغ *|فرغ *|امسح كل *|امسح كل ما في *|احذف كل ما في *|نظف *",
     "leere *|leer *|* leeren|lösche alles auf *|lösch alles auf *|lösche alles von *|alles von * löschen|mach * leer",
     "vide *|vider *|efface tout *|efface tout sur *|supprime tout sur *|supprime tout de *|supprime tout dans *",
     "vacía *|vaciar *|borra todo de *|borra todo en *|elimina todo de *|limpia *"),
    # Sure that it is for the shopping: "we are out of toothpaste". Then only with things that are bought: "we need milk".
    ("list.need", "we are out of *|we're out of *|i am out of *|i'm out of *|we ran out of *|i ran out of *|we have run out of *|we've run out of *|we need to buy *|we need to get *|need to buy *|buy *|buy some *|we're low on *|we are low on *|we're running low on *|we are running low on *|running low on *|remember to buy *|we're running out of *|we are running out of *",
     "ينقصنا *|ناقصنا *|نقصنا *|ينقصنا شوية *|عندنا نقص في *|عندنا نقص *|نقص عندنا *|ناقص عندنا *|خلص عندنا *|خلصت عندنا *|عندنا خلص *|عندنا خلصت *|نفد عندنا *|خلص *|خلصت *|نفد *|نفدت *|نفذ *|ما بقي *|لم يبق *|اشتر *|اشتري *|لازم نشتري *|يجب أن نشتري *|علينا شراء *",
     "wir haben kein * mehr|wir haben keine * mehr|wir haben keinen * mehr|ich habe kein * mehr|ich habe keine * mehr|* ist alle|* sind alle|* ist aus|kauf *|kaufe *|* kaufen|wir müssen * kaufen|ich muss * kaufen|uns fehlt *|uns fehlen *",
     "il n'y a plus de *|on n'a plus de *|nous n'avons plus de *|je n'ai plus de *|il faut acheter *|achète *|acheter *|on manque de *|il manque *|il faut racheter *",
     "no queda *|no quedan *|no hay más *|se acabó *|se acabaron *|se ha acabado *|se terminó *|compra *|comprar *|hay que comprar *|tenemos que comprar *|tengo que comprar *|nos falta *|nos faltan *"),
    ("list.need.maybe", "we need *|we need some *|we need more *|i need *|i need some *|need *|we have no *|we've got no *|we haven't got any *|there is no *|there's no *|there is no * left|there's no * left|there are no * left|no more *|we don't have any *|get some *",
     "نحتاج *|نحتاج إلى *|محتاجين *|ما في *|لا يوجد *|ما عندنا *|ليس عندنا *",
     "wir brauchen *|ich brauche *|es gibt kein * mehr|es gibt keine * mehr|kein * mehr|keine * mehr",
     "on a besoin de *|il nous faut *|j'ai besoin de *|nous avons besoin de *|il n'y a pas de *|pas de *",
     "necesitamos *|necesito *|no hay *|no tenemos *|falta *"),
    # Things that are bought, for "add eggs" when there are several lists, and for "we need milk".
    ("list.food", "milk|eggs|egg|bread|butter|cheese|pasta|rice|flour|sugar|salt|pepper|oil|tea|coffee|juice|water|apples|apple|bananas|banana|oranges|potatoes|tomatoes|onions|carrots|lettuce|fruit|vegetables|meat|chicken|fish|beef|ham|bacon|sausages|yoghurt|yogurt|cereal|biscuits|cookies|crisps|chocolate|jam|honey|soup|beans|toothpaste|soap|shampoo|nappies|diapers|wipes|tissues|toilet|paper|bin|bags|washing|powder|detergent|batteries|wine|beer|cream|ketchup|lemons|garlic|cat food|dog food|nuts|peas|cucumber|grapes|chips|formula|baby food|light bulbs|bulbs|candles|plasters|foil|kitchen roll|sponges|bleach|washing up liquid|noodles|spaghetti|vinegar|mustard|mayonnaise|crackers|lemonade|cat litter|deodorant|toothbrush|sunscreen|avocados|mince|salmon|tuna|ice cream",
     "حليب|بيض|خبز|زبدة|جبن|جبنة|رز|أرز|سكر|ملح|زيت|شاي|قهوة|عصير|ماء|مياه|تفاح|موز|برتقال|بطاطا|بطاطس|طماطم|بندورة|بصل|جزر|خس|فواكه|خضار|لحم|دجاج|سمك|لبن|زبادي|معكرونة|طحين|دقيق|عسل|مربى|شوكولا|شوكولاتة|صابون|شامبو|معجون|حفاضات|مناديل|خيار|عنب|حمص|فول",
     "milch|eier|ei|brot|butter|käse|nudeln|reis|mehl|zucker|salz|pfeffer|öl|tee|kaffee|saft|wasser|äpfel|apfel|bananen|orangen|kartoffeln|tomaten|zwiebeln|karotten|möhren|salat|obst|gemüse|fleisch|hähnchen|fisch|wurst|schinken|joghurt|müsli|kekse|chips|schokolade|marmelade|honig|suppe|zahnpasta|seife|shampoo|windeln|taschentücher|klopapier|toilettenpapier|batterien|wein|bier|sahne|gurke|trauben",
     "lait|oeufs|œufs|oeuf|pain|beurre|fromage|pâtes|riz|farine|sucre|sel|poivre|huile|thé|café|jus|eau|pommes|pomme|bananes|oranges|patates|tomates|oignons|carottes|salade|fruits|légumes|viande|poulet|poisson|jambon|yaourt|yaourts|céréales|biscuits|chocolat|confiture|miel|soupe|dentifrice|savon|shampooing|couches|mouchoirs|papier|vin|bière|crème|concombre|raisin",
     "leche|huevos|huevo|pan|mantequilla|queso|pasta|arroz|harina|azúcar|sal|pimienta|aceite|té|café|zumo|jugo|agua|manzanas|plátanos|naranjas|patatas|papas|tomates|cebollas|zanahorias|lechuga|fruta|verduras|carne|pollo|pescado|jamón|yogur|cereales|galletas|chocolate|mermelada|miel|sopa|jabón|champú|pañales|pañuelos|papel|vino|cerveza|nata|pepino|uvas"),
    # Two things that are bought and are one thing together, so a spoken list without commas keeps them whole.
    ("list.whole", "toilet paper|toilet roll|bin bags|tea bags|washing powder|apple juice|orange juice|fruit juice|cream cheese|chicken soup|fish soup|coffee beans|milk chocolate|chocolate milk|rice milk|chocolate biscuits|chocolate cookies|cheese biscuits|fruit tea|garlic bread|beef soup|bean soup|honey water|water bottles|soup beans|meat balls|chicken nuggets",
     "عصير تفاح|عصير برتقال|ورق تواليت|خبز وجبن", "kaffee bohnen|schokolade kekse|saft wasser", "papier toilette|jus pommes|lait chocolat", "papel higiénico|zumo naranjas|leche chocolate"),
    # What joins several things in one sentence, and pairs that are one thing.
    ("list.and", "and|&|plus", "و", "und", "et", "y|e"),
    ("list.together", "fish and chips|salt and vinegar|mac and cheese|macaroni and cheese|bread and butter|peanut butter and jelly|cheese and onion|sweet and sour|gin and tonic|salt and pepper",
     "fish and chips", "fish and chips|salz und pfeffer", "fish and chips|sel et poivre|pain et chocolat", "fish and chips|sal y pimienta|mar y montaña"),
    ("cal.cancel", "cancel *|* is cancelled|* is canceled|* has been cancelled|* has been canceled|* was cancelled|* was canceled|* got cancelled|* got canceled|* is off|* is not happening|* isn't happening|* won't happen|call off *|call * off|scrap *|delete * from the calendar|remove * from the calendar|delete * from my calendar|remove * from my calendar|take * out of the calendar|take * off the calendar",
     "ألغ *|ألغي *|إلغاء *|تم إلغاء *|* ملغي|* ملغى|* ملغية|* انلغى|* اتلغى|* اتلغت|احذف * من التقويم|احذف موعد *|امسح موعد *",
     "sag * ab|sage * ab|* absagen|* fällt aus|* ist abgesagt|* wurde abgesagt|storniere *|* stornieren|lösche * aus dem kalender|lösch * aus dem kalender|streiche * aus dem kalender|* findet nicht statt",
     "annule *|annuler *|* est annulé|* est annulée|* a été annulé|* a été annulée|* n'a pas lieu|supprime * du calendrier|enlève * du calendrier|retire * du calendrier|efface * du calendrier",
     "cancela *|cancelar *|anula *|* está cancelado|* está cancelada|* se cancela|* se canceló|* ha sido cancelado|* ha sido cancelada|borra * del calendario|quita * del calendario|elimina * del calendario"),
    ("cal.when", "when is *|when's *|when does * come|when does * start|when do * come|when is * coming|when do i see *|when am i seeing *|when do i have *|when have i got *|what time is *|what time does * start|what time does * come|what time do i have *|what day is *|what day does * come|when will * come",
     "متى *|متى موعد *|امتى *|متى يأتي *|متى تأتي *|متى يجي *|في أي يوم *|في أي ساعة *|أي ساعة *|في أي وقت *|ما موعد *",
     "wann ist *|wann kommt *|wann habe ich *|wann hab ich *|um wie viel uhr ist *|um wieviel uhr ist *|um wie viel uhr kommt *|an welchem tag ist *|wann fängt * an|wann beginnt *",
     "quand est *|c'est quand *|quand vient *|quand a lieu *|quand est-ce que j'ai *|à quelle heure est *|à quelle heure vient *|quel jour est *|quand commence *",
     "cuándo es *|cuándo viene *|cuándo tengo *|a qué hora es *|a qué hora viene *|qué día es *|cuándo empieza *|a qué hora tengo *"),
    # The next thing in the calendar, and what is coming: no star, the whole sentence.
    ("cal.next", "what's next|what is next|whats next|what comes next|what's my next appointment|what is my next appointment|when is my next appointment|when's my next appointment|my next appointment|next appointment|what do i have next|what have i got next|what's on next|what is my next thing",
     "ما التالي|ماذا بعد|ما موعدي القادم|ما هو موعدي القادم|متى موعدي القادم|موعدي القادم|ماذا لدي بعد ذلك",
     "was kommt als nächstes|was steht als nächstes an|was ist als nächstes|was ist mein nächster termin|wann ist mein nächster termin|mein nächster termin|nächster termin|was habe ich als nächstes",
     "qu'est-ce qui vient ensuite|c'est quoi la suite|quel est mon prochain rendez-vous|quand est mon prochain rendez-vous|c'est quand mon prochain rendez-vous|mon prochain rendez-vous|prochain rendez-vous|qu'est-ce que j'ai ensuite",
     "qué sigue|qué viene después|cuál es mi próxima cita|cuándo es mi próxima cita|mi próxima cita|próxima cita|qué tengo después"),
    ("cal.coming", "what's on my calendar|what is on my calendar|whats on my calendar|what's in my calendar|what is in my calendar|what do i have in my calendar|what's in my diary|what is in my diary|what's on my schedule|what is on my schedule|what's my schedule|what is my schedule|what does my week look like|what does the week look like|how does my week look|how does the week look|what's coming up|what is coming up|what's coming|what is coming|anything coming up",
     "ماذا في تقويمي|ما في تقويمي|ما هو جدولي|ما جدولي|كيف يبدو أسبوعي|ماذا لدي قريبا",
     "was steht in meinem kalender|was ist in meinem kalender|was habe ich im kalender|wie sieht meine woche aus|wie sieht die woche aus|was steht an|was kommt",
     "qu'est-ce qu'il y a dans mon calendrier|qu'est-ce que j'ai dans mon calendrier|c'est quoi mon programme|quel est mon programme|à quoi ressemble ma semaine|qu'est-ce qui m'attend",
     "qué hay en mi calendario|qué tengo en mi calendario|cuál es mi agenda|qué tengo en la agenda|cómo es mi semana|qué me espera|qué viene"),
    # An entry that is there gets another day or time: what it is, and when it is now.
    ("cal.shift", "* is now at *|* is now on *|* is at * now|* is on * now|* is at * not *|* is on * not *|* is at * instead|* is on * instead|* moved to *|* got moved to *|* has moved to *|* has been moved to *|* was moved to *|* starts at * now|put * on *|push * to *|push * back to *|reschedule * to *|reschedule * for *",
     "* صار الساعة *|* أصبح الساعة *|* الآن الساعة *|* الساعة * وليس *|* الساعة * مش *|* صار يوم *|* أصبح يوم *|* تأجل إلى *|* انتقل إلى *|انقل * إلى *|أجل * إلى *|غير * إلى *",
     "* ist jetzt um *|* ist jetzt am *|* ist um * nicht um *|* ist um * und nicht um *|* ist am * nicht am *|* auf * verschieben|* verschieben auf *|verschiebe * auf *|verschieb * auf *|verlege * auf *|* auf * verlegen|* wurde auf * verschoben|* ist auf * verschoben|* wurde auf * verlegt",
     "* est maintenant à *|* est maintenant le *|* est à * pas à *|* est à * et pas à *|* est à * et non à *|* est déplacé à *|* est déplacé au *|* a été déplacé à *|* a été déplacé au *|déplace * à *|déplace * au *|décale * à *|décale * au *|reporte * à *|reporte * au *|mets * plutôt à *",
     "* ahora es a las *|* ahora es el *|* es ahora a las *|* es ahora el *|* es a las * no a las *|* es a las * y no a las *|mueve * a las *|mueve * al *|cambia * a las *|cambia * al *|pasa * a las *|pasa * al *|aplaza * al *|* se ha movido al *|* pasa al *"),
    # "The dentist is at 11": only a time, for one whose day is known.
    ("cal.at", "* is at *|* starts at *|* begins at *|put * at *|set * at *|make * at *|have * at *", "* الساعة *|اجعل * الساعة *|ضع * الساعة *", "* ist um *|* beginnt um *|* fängt um * an|leg * auf *|lege * auf *|setz * auf *|setze * auf *", "* est à *|* commence à *|mets * à *|mettez * à *", "* es a las *|* empieza a las *|pon * a las *|ponga * a las *"),
    # A reminder some time before an entry: how long before, and which one.
    ("cal.before", "remind me * before *|remind me * before * starts|ring * before *|tell me * before *",
     "ذكرني قبل * من *|ذكرني قبل * ب*",
     "erinnere mich * vor *|erinner mich * vor *|erinnere mich am * vor *",
     "rappelle-moi * avant *|rappelle-moi *",
     "recuérdame * antes de *|recuérdame * antes del *"),
    # Words near these: a counter set back, the words of a text counted, the time asked for.
    ("reset", "reset *|set * to zero|set * back to zero|put * back to zero|start * again from zero|zero *|clear * to zero",
     "صفر *|أعد * إلى الصفر|رجع * للصفر",
     "setze * zurück|setz * zurück|* zurücksetzen|stell * auf null|stelle * auf null|setze * auf null",
     "remets * à zéro|remet * à zéro|réinitialise *|mets * à zéro|remise à zéro de *",
     "reinicia *|pon * a cero|resetea *|reinicia * a cero|vuelve a poner * a cero"),
    ("words.count", "how many words is *|how many words are in *|how many words are there in *|how many words does * have|how many words has *|how many words in *|count the words in *|count the words of *|count words in *|word count of *|word count for *|how long is * in words",
     "كم كلمة في *|كم عدد كلمات *|عد كلمات *|كم كلمة *",
     "wie viele wörter hat *|wie viele wörter sind in *|wie viele wörter stehen in *|zähle die wörter in *|zähl die wörter in *|wörter in *",
     "combien de mots dans *|combien de mots a *|combien de mots fait *|combien de mots il y a dans *|compte les mots de *|compte les mots dans *",
     "cuántas palabras tiene *|cuántas palabras hay en *|cuenta las palabras de *|cuenta las palabras en *"),
    ("time.now", "what time is it|what time is it now|what's the time|what is the time|what is the time now|what's the time now|tell me the time|the time please|time please|do you have the time|what's the date|what is the date|what's the date today|what is the date today|what's today's date|what is today's date|today's date|what day is it today|what day is today|which day is it today",
     "كم الساعة|كم الساعة الآن|كم الساعه الحين|قديش الساعة|الساعة كم|ما الوقت|كم الوقت|ما التاريخ|ما تاريخ اليوم|ما التاريخ اليوم|أي يوم اليوم",
     "wie spät ist es|wie spät ist es jetzt|wie viel uhr ist es|wieviel uhr ist es|wie viel uhr haben wir|sag mir die uhrzeit|welches datum ist heute|welches datum haben wir|der wievielte ist heute|welcher tag ist heute",
     "quelle heure est-il|quelle heure il est|il est quelle heure|vous avez l'heure|tu as l'heure|quelle heure est il maintenant|quelle est la date|quelle est la date aujourd'hui|on est le combien|quel jour sommes-nous|quel jour on est",
     "qué hora es|qué hora es ahora|me dices la hora|tienes hora|qué horas son|qué fecha es hoy|qué fecha es|a qué fecha estamos|qué día es hoy"),
    ("med.took", "i took my *|i've taken my *|i have taken my *|i've had my *|i have had my *|i just took my *|i already took my *|i took the *|i've taken the *",
     "أخذت *|تناولت *|شربت *",
     "ich habe * genommen|ich hab * genommen|ich habe meine * genommen|ich habe schon * genommen",
     "j'ai pris *|j'ai déjà pris *",
     "tomé *|ya tomé *|me tomé *|he tomado *"),
    ("med.taken", "did i take my *|i can't remember if i took my *|i can't remember whether i took my *|i don't know if i took my *|i forgot if i took my *|i can't remember if i had my *|did i take *|have i taken my *|have i taken *|did i have my *|have i had my *|did i already take my *|have i already taken my *",
     "هل أخذت *|هل أخذت * اليوم|هل شربت *|أخذت * ولا لا|هل تناولت *",
     "habe ich * genommen|hab ich * genommen|habe ich schon * genommen|hab ich schon * genommen|habe ich heute * genommen|habe ich heute schon * genommen",
     "est-ce que j'ai pris *|ai-je pris *|j'ai déjà pris *|est-ce que j'ai déjà pris *|j'ai pris * ou pas",
     "tomé *|he tomado *|ya tomé *|ya he tomado *|me tomé *|me he tomado *"),
    # Wishes this device can't do, said so before they are taken for something near: "what's on tv", "open my email".
    ("not.tv", "what's on tv|what is on tv|what's on television|what is on television|what's on the telly|tv guide|tv programme|tv program",
     "ماذا يعرض التلفزيون|ماذا على التلفزيون|ماذا على التلفاز|ماذا يعرض التلفاز|برامج التلفزيون|شو في عالتلفزيون|شو في على التلفزيون",
     "was läuft im fernsehen|was kommt im fernsehen|was läuft heute abend im fernsehen|fernsehprogramm|was kommt heute im tv|was läuft im tv",
     "qu'est-ce qu'il y a à la télé|qu'est-ce qui passe à la télé|programme télé|quoi à la télé",
     "qué hay en la tele|qué ponen en la tele|programación de televisión|qué dan en la tele|qué hay en la televisión|programación de la tele"),
    ("not.mail", "send an email|send email|send a mail|send an e-mail|write an email|write an e-mail|email|e-mail|open my email|open my emails|open my mail|open email|open my inbox|check my email|check my emails|check my mail|read my email|read my emails|show my email|show me my email|my emails|my email",
     "أرسل بريد|أرسل إيميل|ارسل ايميل|ابعث ايميل|إيميل|ايميل|افتح بريدي|افتح البريد|افتح بريدي الإلكتروني|افتح الإيميل|اقرأ بريدي|افحص بريدي|بريدي",
     "schick eine e-mail|schreib eine e-mail|sende eine e-mail|e-mail|öffne meine e-mails|öffne meine mails|öffne mein postfach|öffne meine e-mail|meine e-mails|meine mails|lies meine e-mails|zeig meine e-mails",
     "envoie un mail|envoie un e-mail|envoyer un mail|envoie un courriel|écris un mail|e-mail|courriel|ouvre mes e-mails|ouvre mes mails|ouvre ma messagerie|ouvre mes courriels|ouvre ma boîte mail|lis mes e-mails|mes e-mails|mes mails",
     "envía un correo|manda un correo|enviar un correo|escribe un correo|email|abre mi correo|abre mis correos|abre mi email|abre mi bandeja de entrada|lee mi correo|mis correos|mi correo"),
    # Wishes that nothing here can do: one of these words is enough, and what is said is `cannot.` and the key.
    ("not.later", "tomorrow|next week|next month|on monday|on tuesday|on wednesday|on thursday|on friday|on saturday|on sunday", "غدا|الأسبوع القادم|الشهر القادم|يوم الاثنين|يوم الثلاثاء|يوم الأربعاء|يوم الخميس|يوم الجمعة|يوم السبت|يوم الأحد",
     "morgen|nächste woche|nächsten monat|am montag|am dienstag|am mittwoch|am donnerstag|am freitag|am samstag|am sonntag", "demain|la semaine prochaine|le mois prochain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche",
     "mañana|la semana que viene|el mes que viene|el lunes|el martes|el miércoles|el jueves|el viernes|el sábado|el domingo"),
    ("not.call", "call|phone|ring|dial", "اتصل|اتصال|هاتف", "anrufen|anruf|telefonieren|ruf|rufe", "appeler|appelle|téléphoner", "llamar|llama|telefonear"),
    ("not.send", "message|text|email|mail|send|whatsapp", "رسالة|أرسل|ارسل|بريد|واتساب", "nachricht|schick|schicke|sende|senden|mail|e-mail|whatsapp", "message|envoie|envoyer|mail|e-mail|courriel|whatsapp", "mensaje|envía|enviar|manda|correo|whatsapp"),
    ("not.home", "kettle|coffee machine|fan|heater|blinds|curtains|light|lights|lamp|heating|door|tv|television|oven|washing machine", "ضوء|الأضواء|مصباح|تدفئة|باب|تلفاز|تلفزيون|فرن|غسالة", "licht|lichter|lampe|heizung|tür|fernseher|ofen|waschmaschine", "lumière|lumières|lampe|chauffage|porte|télé|télévision|four|machine à laver", "luz|luces|lámpara|calefacción|puerta|tele|televisión|horno|lavadora"),
    ("not.play", "music|song|radio|video|movie|film|sing", "موسيقى|أغنية|راديو|فيديو|فيلم|غن", "musik|lied|radio|video|film|sing", "musique|chanson|radio|vidéo|film|chante", "música|canción|radio|vídeo|película|canta"),
    ("not.buy", "order|book a table|book a flight|book a room|book a hotel|book an appointment|book me|book us|book the|book dinner|book tickets|taxi|ticket|tickets|flight|hotel|pizza|pay", "اطلب|احجز|تاكسي|تذكرة|تذاكر|رحلة|فندق|بيتزا|ادفع", "bestell|bestelle|bestellen|buche|buchen|taxi|ticket|tickets|flug|hotel|pizza|bezahle|bezahlen", "commande|commander|réserve|réserver|taxi|billet|billets|vol|hôtel|pizza|paie|payer", "pide|pedir|reserva|reservar|taxi|billete|billetes|entrada|vuelo|hotel|pizza|paga|pagar"),
    ("not.sum", "plus|minus|divided|multiplied|percent", "زائد|ناقص|مقسوم|مضروب|بالمئة", "geteilt|multipliziert|prozent", "divisé|multiplié|pourcent", "dividido|multiplicado|por ciento"),
    ("not.translate", "translate|translation|how do you say|how do i say|what is the word for|what's the word for", "ترجم|ترجمة", "übersetze|übersetzen|übersetzung", "traduis|traduire|traduction", "traduce|traducir|traducción"),
    ("not.print", "print|printer", "اطبع|طباعة|طابعة|طابعتي|الطابعة", "drucke|drucken|drucker|ausdrucken", "imprime|imprimer|imprimante", "imprime|imprimir|impresora"),
    ("not.know", "explain|tell me about|what time does|what time do|when does|when do the|what's|what is|who|why|joke|story|tell me|how do|how does|how old|how can", "ما هو|ما هي|من هو|لماذا|نكتة|قصة|قل لي|كيف", "was ist|wer|warum|witz|geschichte|erzähl|wie alt|wie kann|wie macht", "qu'est-ce que|qui|pourquoi|blague|histoire|raconte|comment", "qué es|quién|por qué|chiste|cuento|historia|cuéntame|cómo"),
    # Photos and sound of the person's own (core/media_words.blood). A star is a name, a title, or a number of minutes.
    ("media.take", "take a photo|take a picture|take a selfie|take photo|a new photo|open the camera|camera", "التقط صورة|خذ صورة|صورني|افتح الكاميرا|الكاميرا",
     "mach ein foto|mache ein foto|foto machen|ein foto aufnehmen|öffne die kamera|kamera", "prends une photo|prendre une photo|fais une photo|ouvre l'appareil photo|appareil photo", "haz una foto|toma una foto|saca una foto|hacer una foto|abre la cámara|cámara"),
    ("media.new.photo", "a photo|a new photo|a photo of *|a photo of my *|a picture of my *|photo of my *|picture of my *",
     "صورة فوتوغرافية|صورة من جهازي",
     "ein foto|ein foto von *|ein bild von meinem *|ein bild von meiner *",
     "une photo|une photo de *|une image de mon *|une image de ma *",
     "una foto|una foto de *|una imagen de mi *"),
    ("media.add.photo", "add a picture|add a photo|add pictures|add photos|add a picture from this device|add my photos|choose a picture|choose a photo|choose photos|bring in a photo", "أضف صورة|أضف صورا|اختر صورة|اختر صورا",
     "füge ein bild hinzu|füge ein foto hinzu|bild hinzufügen|foto hinzufügen|fotos hinzufügen|wähle ein foto|wähle ein bild|foto auswählen", "ajoute une photo|ajoute une image|ajoute des photos|ajouter une photo|choisis une photo|choisir une photo",
     "añade una foto|añade una imagen|añade fotos|agrega una foto|añadir una foto|elige una foto|elegir una foto"),
    ("media.add.sound", "add music|add my music|add a song|add songs|add some music|choose music|choose songs|choose a song|bring in my music", "أضف موسيقى|أضف أغنية|أضف أغاني|اختر أغنية|اختر موسيقى",
     "füge musik hinzu|musik hinzufügen|füge ein lied hinzu|lied hinzufügen|lieder hinzufügen|wähle musik|musik auswählen", "ajoute de la musique|ajouter de la musique|ajoute une chanson|ajoute des chansons|choisis une chanson|choisir de la musique",
     "añade música|añadir música|agrega música|añade una canción|añade canciones|elige una canción|elegir música"),
    ("media.frame", "a picture frame|picture frame|a photo frame|photo frame|a frame for my photos|a frame with my photos|show my photos in a frame", "إطار صور|إطار صورة|إطار لصوري",
     "ein bilderrahmen|bilderrahmen|ein fotorahmen|fotorahmen|ein rahmen für meine fotos", "un cadre photo|cadre photo|un cadre pour mes photos|cadre photos", "un marco de fotos|marco de fotos|un portarretratos|portarretratos|un marco para mis fotos"),
    ("media.photos", "my photos|see my photos|see my pictures|look at my pictures|i want to see my photos|i want to look at my photos|can i see my photos|let me see my photos|i want to see my pictures|show my photos|show me my photos|photos|my pictures|show my pictures|show me my pictures|look at my photos|open my photos", "صوري|أرني صوري|اعرض صوري|الصور",
     "meine fotos|zeig meine fotos|zeig mir meine fotos|fotos|meine bilder|zeig mir meine bilder", "mes photos|montre mes photos|montre-moi mes photos|photos|mes images", "mis fotos|muestra mis fotos|muéstrame mis fotos|fotos|mis imágenes"),
    ("media.name", "this is *|that is *|that's *|call this photo *|call it *|name this photo *|name the photo *|the photo is called *", "هذه *|هذا *|سم الصورة *|اسم الصورة *",
     "das ist *|dies ist *|das sind *|nenne das foto *|nenn das foto *|das foto heißt *", "c'est *|ce sont *|voici *|appelle cette photo *|nomme cette photo *|la photo s'appelle *", "esta es *|este es *|esto es *|estos son *|llama a esta foto *|la foto se llama *"),
    ("media.find", "show the photo of *|show me the photo of *|the photo of *|photo of *|find the photo of *|show the picture of *|show me the picture of *|the picture of *|show the photo *|find the photo *|where is the photo of *|show the photos of *|photos of *",
     "أرني صورة *|صورة *|اعرض صورة *|أين صورة *|ابحث عن صورة *", "zeig das foto von *|zeig mir das foto von *|das foto von *|foto von *|zeig das bild von *|zeig mir das bild von *|das bild von *|such das foto von *|wo ist das foto von *|fotos von *",
     "montre la photo de *|montre-moi la photo de *|la photo de *|photo de *|trouve la photo de *|où est la photo de *|photos de *", "muestra la foto de *|muéstrame la foto de *|la foto de *|foto de *|busca la foto de *|dónde está la foto de *|fotos de *"),
    ("media.delete", "delete this photo|delete the photo|delete that photo|remove this photo|remove the photo|delete this picture|delete the picture|throw this photo away", "احذف هذه الصورة|احذف الصورة|امسح الصورة|امسح هذه الصورة",
     "lösche dieses foto|lösche das foto|foto löschen|lösch das foto|lösche dieses bild|lösche das bild", "supprime cette photo|supprime la photo|efface cette photo|efface la photo|supprimer la photo", "borra esta foto|borra la foto|elimina esta foto|elimina la foto|borrar la foto"),
    ("media.delete.of", "delete the photo of *|remove the photo of *|delete the picture of *|delete the song *|remove the song *", "احذف صورة *|امسح صورة *|احذف أغنية *",
     "lösche das foto von *|lösch das foto von *|lösche das bild von *|lösche das lied *", "supprime la photo de *|efface la photo de *|supprime la chanson *", "borra la foto de *|elimina la foto de *|borra la canción *"),
    ("media.page", "put this photo on a page|put the photo on a page|put this photo on the page|put this picture on a page|put the photo on my page|this photo on a page", "ضع هذه الصورة على صفحة|ضع الصورة على صفحة|ضع الصورة على الصفحة",
     "setz dieses foto auf eine seite|setze dieses foto auf eine seite|das foto auf eine seite|dieses foto auf eine seite|foto auf die seite", "mets cette photo sur une page|mets la photo sur une page|cette photo sur une page", "pon esta foto en una página|pon la foto en una página|esta foto en una página"),
    ("media.player", "a music player|music player|player|my music|show my music|a player|my songs", "مشغل الموسيقى|مشغل موسيقى|موسيقاي|أغانيي",
     "ein musikplayer|musikplayer|player|meine musik|zeig meine musik|meine lieder", "un lecteur de musique|lecteur de musique|lecteur|ma musique|mes chansons", "un reproductor de música|reproductor de música|reproductor|mi música|mis canciones"),
    ("media.play", "play my music|play my songs|play everything|play all|play all my music", "شغل موسيقاي|شغل أغانيي|شغل كل شيء", "spiel meine musik|spiele meine musik|meine musik spielen|spiel alles|spiel meine lieder",
     "joue ma musique|mets ma musique|jouer ma musique|joue tout|joue mes chansons", "pon mi música|poner mi música|reproduce mi música|pon todo|pon mis canciones"),
    ("media.play.what", "play *|put on *|listen to *|i want to hear *", "شغل *|أريد أن أسمع *|أسمعني *", "spiel *|spiele *|mach * an|ich will * hören|* abspielen|* hören", "joue *|mets *|écouter *|je veux écouter *|fais-moi écouter *", "pon *|reproduce *|toca *|escuchar *|quiero escuchar *"),
    ("media.pause", "pause|pause the music|pause it|stop the music|stop music|hold the music|music off|turn off the music|turn the music off", "أوقف الموسيقى|إيقاف مؤقت|أوقف مؤقتا|توقف|أوقف الأغنية|أطفئ الموسيقى",
     "pause|pausiere|musik pausieren|musik aus|stopp die musik|stoppe die musik|mach die musik aus|halt die musik an", "pause|mets en pause|mets sur pause|arrête la musique|coupe la musique|stoppe la musique", "pausa|pausar|pon en pausa|para la música|detén la música|apaga la música|quita la música"),
    ("media.resume", "resume|continue|go on|carry on|play on|continue the music|resume the music|play again|play", "تابع|استمر|أكمل|تابع الموسيقى|شغل", "weiter|weiterspielen|spiel weiter|musik weiter|fortsetzen",
     "continue|reprends|reprendre|continue la musique|reprends la musique|lecture", "sigue|continúa|continuar|reanuda|sigue con la música"),
    ("media.next", "next|next song|next one|the next song|skip|skip this|skip this song|skip this one|next track", "التالي|الأغنية التالية|التالية|تخطى|تخط هذه",
     "nächstes|nächstes lied|das nächste lied|nächster titel|überspringen|überspring das", "suivant|suivante|chanson suivante|la chanson suivante|la suivante|passe|passe cette chanson", "siguiente|la siguiente|siguiente canción|la siguiente canción|salta|salta esta|pasa esta"),
    ("media.back", "previous|previous song|the previous song|the song before|the last song|go back a song|previous track|song before", "السابق|الأغنية السابقة|السابقة",
     "vorheriges|vorheriges lied|das vorherige lied|das lied davor|voriges lied|letztes lied", "précédent|précédente|chanson précédente|la chanson précédente|la précédente", "anterior|la anterior|canción anterior|la canción anterior"),
    ("media.louder", "louder|turn it up|turn up the music|turn the music up|volume up|make it louder|a bit louder", "أعلى|ارفع الصوت|علي الصوت|أعلى قليلا", "lauter|mach lauter|mach es lauter|musik lauter|etwas lauter|dreh auf",
     "plus fort|monte le son|augmente le volume|un peu plus fort", "más alto|más fuerte|sube el volumen|súbelo|un poco más alto"),
    ("media.quieter", "quieter|softer|turn it down|turn down the music|turn the music down|volume down|make it quieter|a bit quieter|too loud|not so loud", "أخفض|اخفض الصوت|أخفض الصوت|وطي الصوت|أهدأ|الصوت عال",
     "leiser|mach leiser|mach es leiser|musik leiser|etwas leiser|zu laut|nicht so laut", "moins fort|baisse le son|baisse le volume|un peu moins fort|trop fort", "más bajo|baja el volumen|bájalo|un poco más bajo|demasiado alto|muy alto"),
    ("media.sleep", "stop in * minutes|stop in * minute|stop the music in * minutes|stop after * minutes|stop playing in * minutes|turn off the music in * minutes|music off in * minutes|sleep timer * minutes|stop in * min",
     "توقف بعد * دقيقة|توقف بعد * دقائق|أوقف الموسيقى بعد * دقيقة|أوقف الموسيقى بعد * دقائق|أوقف بعد * دقيقة|أوقف بعد * دقائق", "stopp in * minuten|stopp in * minute|stopp die musik in * minuten|musik aus in * minuten|in * minuten aus|hör in * minuten auf|nach * minuten aus",
     "arrête dans * minutes|arrête dans * minute|arrête la musique dans * minutes|coupe la musique dans * minutes|stop dans * minutes", "para en * minutos|para en * minuto|para la música en * minutos|apaga la música en * minutos|detén la música en * minutos"),
    ("media.sleep.off", "don't stop the music|do not stop the music|keep playing|cancel the sleep timer|play without stopping", "لا توقف الموسيقى|استمر في التشغيل|ألغ مؤقت النوم", "hör nicht auf|spiel immer weiter|nicht stoppen|schlaftimer aus",
     "n'arrête pas la musique|continue sans arrêt|annule la minuterie de sommeil", "no pares la música|sigue sin parar|cancela el temporizador de sueño"),
    ("media.station", "add the station *|add station *|add a station *|add the radio station *|add radio *|add a radio station *|add the radio *|a radio station *|add the recitation *", "أضف محطة *|أضف المحطة *|أضف إذاعة *|أضف الإذاعة *|أضف تلاوة *|أضف التلاوة *",
     "füge den sender * hinzu|sender * hinzufügen|füge den radiosender * hinzu|radiosender * hinzufügen|neuer sender *", "ajoute la station *|ajoute la radio *|ajouter la station *|ajoute la récitation *", "añade la emisora *|añade la radio *|agrega la emisora *|añadir la emisora *|añade la recitación *"),
    ("media.room", "how much room do my photos take|how much room does my music take|how much room do photos and music take|how much space do my photos use|how much space does my music use|how much room is used|how much room is left|how much space do photos and music use",
     "كم مساحة تأخذ صوري|كم مساحة تأخذ موسيقاي|كم المساحة المستعملة|كم بقي من المساحة", "wie viel platz brauchen meine fotos|wie viel platz braucht meine musik|wie viel platz ist belegt|wie viel platz ist noch frei|wie viel speicher brauchen meine fotos",
     "combien de place prennent mes photos|combien de place prend ma musique|combien de place reste-t-il|combien d'espace est utilisé", "cuánto espacio ocupan mis fotos|cuánto espacio ocupa mi música|cuánto espacio queda|cuánto espacio se usa"),
    ("media.bring", "bring it here|bring it|yes bring it|bring it anyway", "اجلبه إلى هنا|اجلبه|نعم اجلبه", "hierher holen|hol es her|ja hol es", "l'apporter ici|apporte-le|oui apporte-le", "traerlo aquí|tráelo|sí tráelo"),
    # The past in words (core/past.blood). The second star of "past.asit" and the star of "past.rewind" say when.
    ("past.today", "what changed today|what changed|what has changed|what has changed today|what did i change|what did i change today|what was changed today|what is new|what's new",
     "ماذا تغير اليوم|ماذا تغير|ما الذي تغير|ما الذي تغير اليوم|ماذا فعلت اليوم", "was hat sich heute geändert|was hat sich geändert|was wurde heute geändert|was habe ich heute gemacht|was ist neu",
     "qu'est-ce qui a changé aujourd'hui|qu'est-ce qui a changé|qu'est-ce qui a été modifié|qu'ai-je fait aujourd'hui|quoi de neuf", "qué cambió hoy|qué ha cambiado hoy|qué ha cambiado|qué cambió|qué hice hoy|qué hay de nuevo"),
    ("past.yesterday", "what changed yesterday|what did i change yesterday|what was changed yesterday",
     "ماذا تغير أمس|ماذا حدث أمس|ماذا فعلت أمس|ماذا تغير البارحة", "was hat sich gestern geändert|was ist gestern passiert|was habe ich gestern gemacht",
     "qu'est-ce qui a changé hier|que s'est-il passé hier|qu'ai-je fait hier", "qué cambió ayer|qué pasó ayer|qué hice ayer|qué ha cambiado ayer"),
    ("past.who", "who changed *|who has changed *|who made *|who wrote *|who touched *|the story of *|tell me the story of *|history of *|the history of *|what was changed in *|what changed in *|what changed on *",
     "من غير *|من عدل *|من كتب *|قصة *|تاريخ *|ماذا تغير في *", "wer hat * geändert|wer hat * gemacht|wer hat * geschrieben|die geschichte von *|geschichte von *|was wurde an * geändert|was hat sich an * geändert",
     "qui a changé *|qui a modifié *|qui a fait *|qui a écrit *|l'histoire de *|histoire de *|qu'est-ce qui a changé dans *", "quién cambió *|quién ha cambiado *|quién hizo *|quién escribió *|la historia de *|historia de *|qué cambió en *"),
    ("past.who.this", "who changed this|who changed it|who changed that|who did that|who did this|who was that", "من غير هذا|من غير هذه|من فعل هذا",
     "wer hat das geändert|wer war das|wer hat das gemacht", "qui a changé ça|qui a fait ça|qui a modifié ça", "quién cambió esto|quién hizo esto|quién ha cambiado esto"),
    ("past.back", "bring back *|bring * back|i want * back|get * back|get back *|restore *|undelete *|put * back|give me * back|give * back|recover *",
     "أعد *|أرجع *|استرجع *|استعد *", "bring * zurück|hol * zurück|ich will * zurück|ich möchte * zurück|stell * wieder her|* wiederherstellen|* zurückholen",
     "ramène *|rends-moi *|restaure *|récupère *|je veux récupérer *|remets *", "devuélveme *|recupera *|restaura *|quiero recuperar *|trae de vuelta *|vuelve a poner *"),
    ("past.asit", "show me * as it was *|show * as it was *|* as it was *|show me * from *|how was * *|what did * look like *|what did * say *|show me * like it was *",
     "أرني * كما كان *|أرني * كما كانت *|* كما كان *|* كما كانت *", "zeig mir * wie er * war|zeig mir * wie sie * war|zeig mir * wie es * war|zeig mir * von *|* wie es * war|* wie er * war|* wie sie * war",
     "montre-moi * comme il était *|montre-moi * comme elle était *|montre-moi * tel qu'il était *|montre-moi * de *|montre-moi * d' *|* comme il était *|* comme elle était *|* comme c'était *",
     "muéstrame * como estaba *|muéstrame * como era *|enséñame * como estaba *|* como estaba *|muéstrame * de *"),
    ("past.rewind", "rewind to *|rewind *|go back to *|turn everything back to *|turn back to *|make everything as it was *|everything as it was *|i want everything as it was *|put everything back to *|restore everything from *",
     "ارجع إلى *|أعد كل شيء كما كان *|كل شيء كما كان *", "zurück zu *|geh zurück zu *|spule zurück zu *|mach alles wie es * war|alles wie es * war|stell alles von * wieder her",
     "reviens à *|retour à *|remets tout comme *|tout comme c'était *|rétablis tout d' *", "vuelve a *|volver a *|regresa a *|deja todo como estaba *|todo como estaba *|pon todo como estaba *"),
]


# New things made without an AI (core/study.blood, core/tally.blood, core/prayer.blood, core/paper_card.blood, core/units.blood).
# Kept in one block so that others can add rows elsewhere without meeting these.
THINGS = [
    # Flashcards: a star is the subject. "cards.is" are the words between a front and a back.
    ("cards.make", "make flashcards for *|make me flashcards for *|flashcards for *|flash cards for *|make flash cards for *|a set of flashcards for *|flashcards about *|flashcards on *|new flashcards for *|make cards for *|cards for *|flashcards *",
     "اعمل بطاقات تعليمية ل*|اصنع بطاقات تعليمية ل*|بطاقات تعليمية ل*|بطاقات تعليمية عن *|بطاقات مراجعة ل*|بطاقات حفظ ل*|بطاقات لمادة *|بطاقات تعليمية *",
     "mach karteikarten für *|mach mir karteikarten für *|karteikarten für *|lernkarten für *|mach lernkarten für *|karteikarten zu *|lernkarten zu *|karteikarten *",
     "fais des fiches pour *|fais-moi des fiches pour *|des fiches pour *|fiches de révision pour *|fiches de révision de *|des fiches de *|cartes mémoire pour *|flashcards pour *|flashcards de *",
     "haz tarjetas para *|hazme tarjetas para *|tarjetas de estudio para *|tarjetas de estudio de *|tarjetas para *|fichas para *|tarjetas de memoria para *|flashcards de *|flashcards para *"),
    ("cards.new", "flashcards|flash cards|make flashcards|make me flashcards|a set of flashcards|new flashcards|my flashcards|show my flashcards",
     "بطاقات تعليمية|بطاقات مراجعة|اعمل بطاقات تعليمية|بطاقاتي التعليمية", "karteikarten|lernkarten|mach karteikarten|meine karteikarten",
     "fiches de révision|des fiches de révision|fais des fiches|mes fiches|flashcards", "tarjetas de estudio|haz tarjetas de estudio|mis tarjetas|flashcards"),
    ("cards.quiz", "quiz me on *|quiz me about *|quiz me in *|test me on *|test me in *|ask me about *|let's study *|lets study *|practise *|practice *|go through *|quiz me *",
     "اختبرني في *|اختبرني ب*|اسألني عن *|اسألني في *|راجع معي *|لنراجع *|اختبرني *", "frag mich * ab|frag mich zu *|frag mich über *|teste mich in *|lass uns * lernen|lern * mit mir|üben wir *|frag mich *",
     "interroge-moi sur *|interroge moi sur *|interroge-moi en *|teste-moi sur *|teste-moi en *|révise * avec moi|révisons *", "pregúntame sobre *|pregúntame de *|examíname de *|examíname sobre *|ponme a prueba en *|repasa * conmigo|repasemos *|pregúntame *"),
    ("cards.quiz.any", "quiz me|test me|ask me|let's study|lets study|study|practise|practice|start the quiz",
     "اختبرني|اسألني|لنراجع|راجع معي|ابدأ الاختبار", "frag mich ab|frag mich|teste mich|lass uns lernen|abfragen|üben", "interroge-moi|interroge moi|teste-moi|révisons|on révise", "pregúntame|examíname|ponme a prueba|repasemos|vamos a estudiar"),
    ("cards.knew", "i knew it|knew it|i know it|i know|got it|i got it|correct|right|yes|yes i knew it|easy|known",
     "عرفتها|عرفته|كنت أعرفها|كنت أعرفه|أعرفها|أعرفه|صح|صحيح|نعم|سهل", "wusste ich|ich wusste es|gewusst|weiß ich|richtig|ja|ja wusste ich|leicht",
     "je savais|je le savais|je sais|su|juste|oui|oui je savais|facile", "lo sabía|lo sé|sabía|me lo sé|correcto|sí|sí lo sabía|fácil"),
    ("cards.didnt", "no|i didn't know|didn't know|i did not know|i didn't know it|i don't know|don't know|wrong|not yet|no idea|again|no i didn't|not known",
     "لا|لم أعرفها|لم أعرفه|ما عرفتها|ما عرفته|لا أعرف|خطأ|غلط|ليس بعد", "nein|wusste ich nicht|nicht gewusst|ich wusste es nicht|weiß ich nicht|falsch|noch nicht|keine ahnung|nochmal",
     "non|je ne savais pas|je savais pas|je ne sais pas|je sais pas|faux|pas encore|aucune idée|encore", "no|no lo sabía|no sabía|no lo sé|no sé|mal|todavía no|ni idea|otra vez"),
    ("cards.turn", "turn|turn it|turn it over|turn over|flip|flip it|show the answer|show me the answer|what is it|the answer|answer|tell me",
     "اقلب|اقلبها|اقلبه|أرني الجواب|ما الجواب|الجواب|ما هو|قل لي", "umdrehen|dreh um|dreh sie um|zeig die antwort|zeig mir die antwort|antwort|die antwort|was ist es|sag es mir",
     "retourne|retourne-la|retourne la carte|montre la réponse|montre-moi la réponse|la réponse|réponse|c'est quoi|dis-moi", "voltea|voltéala|dale la vuelta|muestra la respuesta|muéstrame la respuesta|la respuesta|respuesta|qué es|dímelo"),
    ("cards.stop", "stop|stop the quiz|stop quizzing me|enough|that's enough|end the quiz|i'm done|i am done|finish",
     "توقف|كفى|أوقف الاختبار|انتهيت|خلاص", "stopp|stop|genug|hör auf|aufhören|beende das abfragen|ich bin fertig|fertig", "stop|arrête|ça suffit|assez|fin|j'ai fini|terminé", "para|basta|ya basta|terminar|he terminado|ya está"),
    ("cards.is", "is|are|means|mean", "هو|هي|هم|تعني|يعني|معناها|معناه", "ist|sind|bedeutet|heißt|heisst", "est|sont|signifie|veut dire|c'est", "es|son|significa|quiere decir"),
    # A timetable for school or work.
    ("timetable", "timetable|a timetable|my timetable|the timetable|make a timetable|make me a timetable|a school timetable|my school timetable|school timetable|a timetable for school|a timetable for work|a work timetable|class schedule|a class schedule|my class schedule|weekly schedule|a weekly schedule|my week at school|lesson timetable",
     "جدول حصص|جدول الحصص|جدولي|جدول دراسي|الجدول الدراسي|جدول المدرسة|جدول مدرسي|جدول أسبوعي|جدول العمل|اعمل جدول حصص|اعمل جدولا دراسيا", "stundenplan|ein stundenplan|mein stundenplan|den stundenplan|mach einen stundenplan|mach mir einen stundenplan|wochenplan|ein wochenplan|mein wochenplan|arbeitsplan|schulstundenplan",
     "emploi du temps|un emploi du temps|mon emploi du temps|l'emploi du temps|fais un emploi du temps|fais-moi un emploi du temps|emploi du temps scolaire|planning de la semaine|un planning hebdomadaire", "horario|un horario|mi horario|el horario|horario de clases|mi horario de clases|horario escolar|haz un horario|hazme un horario|horario semanal|horario de trabajo"),
    ("timetable.word", "timetable|schedule|timetables", "جدول|الجدول|جدولي|للجدول|بالجدول", "stundenplan|wochenplan|stundenplans", "emploi|planning", "horario"),
    # Tables with named rows and amounts: a price list has no total, the others do.
    ("table.prices", "price list|a price list|the price list|my price list|prices|the prices|list of prices|a list of prices|price table|a price table|price sheet",
     "قائمة أسعار|قائمة الأسعار|لائحة أسعار|لائحة الأسعار|الأسعار|أسعار", "preisliste|eine preisliste|die preisliste|meine preisliste|preise|die preise|preistabelle",
     "liste de prix|une liste de prix|la liste de prix|ma liste de prix|liste des prix|tarifs|les tarifs|grille de prix|une grille de prix", "lista de precios|una lista de precios|la lista de precios|mi lista de precios|precios|los precios|tarifas"),
    # Only with rows after it: "the menu" alone is somebody else's.
    ("table.menu", "menu|a menu|the menu|our menu|my menu", "المنيو|منيو|قائمة الطعام|قائمة طعام", "speisekarte|eine speisekarte|die speisekarte|karte|menü", "carte|la carte|une carte|menu|un menu|le menu", "carta|la carta|una carta|menú|un menú|el menú"),
    # Words around a name and its amount that say neither: "croissants are 1.60 now".
    ("table.filler", "is|are|now|costs|cost|at|for|goes|go|up|down|becomes|became|price|of|the|a|an|euro|euros|eur|dollar|dollars|usd|pound|pounds|gbp|cents|each|it's|its|is now",
     "الآن|صار|صارت|أصبح|أصبحت|ب|سعر|ثمن|يورو|دولار|درهم|دراهم|ريال|جنيه|الواحد|بـ", "ist|sind|jetzt|kostet|kosten|nun|für|zu|der|die|das|euro|eur|dollar|pfund|cent|je|stück|preis",
     "est|sont|maintenant|coute|coutent|a|à|le|la|les|l|euro|euros|eur|dollar|dollars|livre|livres|centimes|piece|pièce|prix|de", "es|son|ahora|cuesta|cuestan|a|el|la|los|las|euro|euros|eur|dolar|dolares|libra|libras|centimos|cada|uno|una|precio|de"),
    ("table.sums", "table|a table|budget|a budget|my budget|my money|money|a table of my money|a table of money|my spending|spending|expenses|my expenses|costs|my costs|monthly costs|bills|my bills|amounts|a table of amounts",
     "جدول|جدول مبالغ|ميزانية|ميزانيتي|مصاريف|مصاريفي|تكاليف|فواتير|فواتيري", "tabelle|eine tabelle|budget|mein budget|ausgaben|meine ausgaben|kosten|monatliche kosten|rechnungen",
     "tableau|un tableau|budget|mon budget|dépenses|mes dépenses|frais|factures|mes factures", "tabla|una tabla|presupuesto|mi presupuesto|gastos|mis gastos|costes|costos|facturas"),
    ("table.out", "take * out|take out *|take * off|take off *|remove *|delete *|drop *|cross out *|cross * out|strike *|no more *|we don't sell * any more|we don't have * any more|we don't sell *",
     "احذف *|أزل *|شيل *|امسح *|اشطب *|لم يعد عندنا *|ما عاد عندنا *", "nimm * raus|nimm * heraus|nimm * weg|streiche *|streich *|entferne *|lösche *|kein * mehr|keine * mehr|keinen * mehr|wir haben kein * mehr|wir haben keine * mehr",
     "enlève *|retire *|supprime *|barre *|plus de *|on n'a plus de *|nous n'avons plus de *", "quita *|elimina *|borra *|tacha *|ya no hay *|ya no tenemos *|no tenemos más *"),
    ("table.sum", "add up *|what do * cost|what does * cost|how much is *|how much are *|how much for *|how much do * cost|total for *|the total for *|sum up *|ring up *|count up *",
     "اجمع *|احسب *|كم سعر *|كم ثمن *|بكم *|كم حق *|كم المجموع ل*|المجموع ل*", "rechne * zusammen|zähl * zusammen|addiere *|was kosten *|was kostet *|wie viel kosten *|wie viel kostet *|wieviel kosten *|summe für *|summe von *",
     "additionne *|combien pour *|combien coûtent *|combien coûte *|combien font *|fais le total de *|le total de *|total de *", "suma *|cuánto son *|cuánto cuestan *|cuánto cuesta *|cuánto es *|total de *|el total de *|cobra *"),
    ("table.till", "till|a till|the till|cash register|a cash register|checkout|a checkout|open the till|ring up|cashier",
     "صندوق|الصندوق|كاشير|الكاشير|صندوق الدفع|آلة الكاشير", "kasse|eine kasse|die kasse|registrierkasse|eine registrierkasse|kasse öffnen", "caisse|une caisse|la caisse|caisse enregistreuse|une caisse enregistreuse|ouvre la caisse",
     "caja|una caja|la caja|caja registradora|una caja registradora|abre la caja"),
    ("table.and", "and|plus|with", "و|مع", "und|plus|mit", "et|plus|avec", "y|e|más|con"),
    # Prayer times, worked out on this device.
    ("prayer.times", "prayer times|prayer time|the prayer times|my prayer times|times of prayer|salah times|salat times|namaz times|show prayer times|show me the prayer times|show the prayer times|when do i pray|when do we pray|adhan times|azan times",
     "أوقات الصلاة|مواقيت الصلاة|أوقات الصلوات|مواعيد الصلاة|اوقات الصلاه|وقت الصلاة|متى الصلاة|أرني أوقات الصلاة|اعرض أوقات الصلاة", "gebetszeiten|die gebetszeiten|zeig die gebetszeiten|zeig mir die gebetszeiten|meine gebetszeiten|wann bete ich|namazzeiten|gebetszeit",
     "heures de prière|les heures de prière|horaires de prière|les horaires de prière|horaires des prières|heures des prières|montre les horaires de prière|quand prier", "horarios de oración|los horarios de oración|horas de oración|horario de oración|horarios de rezo|horas del rezo|muestra los horarios de oración|cuándo rezo"),
    ("prayer.when", "when is *|what time is *|at what time is *|when does * start|when is * today|when is * prayer|what time is * today|time for *|when's *|when is the * prayer",
     "متى *|متى صلاة *|متى موعد *|موعد *|وقت *|متى يؤذن *|متى أذان *|كم الساعة *|متى وقت *", "wann ist *|um wie viel uhr ist *|wann beginnt *|wann ist heute *|wann ist das * gebet|wann ist *gebet",
     "à quelle heure est *|quand est *|à quelle heure est la prière du *|à quelle heure est la prière de *|quelle heure pour *|c'est quand *|à quelle heure *", "a qué hora es *|cuándo es *|a qué hora es la oración del *|a qué hora es el *|cuándo es el *|a qué hora *"),
    ("prayer.times.in", "prayer times in *|prayer times for *|the prayer times in *|the prayer times for *|prayer times of *",
     "أوقات الصلاة في *|مواقيت الصلاة في *|أوقات الصلاة ب*|مواقيت الصلاة ب*|أوقات الصلاة ل*", "gebetszeiten in *|gebetszeiten für *|die gebetszeiten in *|die gebetszeiten von *",
     "heures de prière à *|horaires de prière à *|les horaires de prière à *|heures de prière pour *|horaires de prière de *", "horarios de oración en *|los horarios de oración en *|horarios de oración de *|horas de oración en *"),
    # The ways of reckoning, by the names people know them by.
    ("prayer.way.mwl", "mwl|muslim world league|the muslim world league|world league|rabita", "رابطة العالم الإسلامي|الرابطة|رابطة العالم الاسلامي", "mwl|muslimische weltliga|islamische weltliga|weltliga", "mwl|ligue islamique mondiale|la ligue islamique mondiale|ligue islamique", "mwl|liga mundial musulmana|la liga mundial musulmana|liga islámica mundial"),
    ("prayer.way.makkah", "makkah|mecca|umm al qura|umm al-qura|saudi|saudi arabia", "أم القرى|ام القرى|مكة|السعودية|تقويم أم القرى", "mekka|umm al qura|saudi arabien|saudi", "la mecque|umm al qura|arabie saoudite", "la meca|meca|umm al qura|arabia saudí"),
    ("prayer.way.egypt", "egypt|egyptian|the egyptian authority|egyptian general authority", "مصر|المصرية|الهيئة المصرية|الهيئة المصرية العامة للمساحة", "ägypten|ägyptisch|ägyptische", "égypte|égyptienne|l'égypte", "egipto|egipcio|egipcia"),
    ("prayer.way.isna", "isna|north america|islamic society of north america|american", "أمريكا الشمالية|الجمعية الإسلامية لأمريكا الشمالية|إسنا", "isna|nordamerika|nordamerikanisch", "isna|amérique du nord|nord américaine", "isna|norteamérica|norteamericano"),
    ("prayer.way.karachi", "karachi|pakistan|university of islamic sciences", "كراتشي|باكستان|جامعة العلوم الإسلامية", "karatschi|karachi|pakistan", "karachi|pakistan", "karachi|pakistán"),
    ("prayer.way.turkey", "turkey|diyanet|turkish|türkiye", "تركيا|ديانت|التركية|رئاسة الشؤون الدينية", "türkei|diyanet|türkisch|türkische", "turquie|diyanet|turque", "turquía|diyanet|turco|turca"),
    ("prayer.way.gulf", "gulf|emirates|uae|the emirates|united arab emirates|dubai", "الإمارات|الخليج|دبي|الامارات", "emirate|golf|vae|vereinigte arabische emirate", "émirats|golfe|eau|émirats arabes unis", "emiratos|golfo|eau|emiratos árabes unidos"),
    ("prayer.way.singapore", "singapore|muis|malaysia|jakim|indonesia|kemenag", "سنغافورة|ماليزيا|إندونيسيا", "singapur|malaysia|indonesien", "singapour|malaisie|indonésie", "singapur|malasia|indonesia"),
    ("prayer.way.france", "france|uoif|12 degrees|french|twelve degrees", "فرنسا|12 درجة|الفرنسية", "frankreich|12 grad|französisch", "france|uoif|12 degrés|française", "francia|12 grados|francés"),
    ("prayer.fajr", "fajr|fadjr|fajar|subh|sobh|dawn prayer|morning prayer", "الفجر|فجر|الصبح|صبح|صلاة الفجر|صلاة الصبح", "fajr|fadschr|fadjr|morgengebet|subh", "fajr|fadjr|sobh|subh|prière de l'aube|prière du matin", "fajr|fayr|subh|oración del alba"),
    ("prayer.sunrise", "sunrise|shuruq|shurooq|sun rise", "الشروق|شروق|شروق الشمس", "sonnenaufgang|schuruk", "lever du soleil|chourouk|shourouk", "salida del sol|amanecer|shuruq"),
    ("prayer.dhuhr", "dhuhr|zuhr|duhr|thuhr|zohr|dhur|noon prayer|midday prayer", "الظهر|ظهر|صلاة الظهر", "dhuhr|zuhr|mittagsgebet|duhr", "dhuhr|dohr|zuhr|prière de midi", "dhuhr|duhr|zuhr|oración del mediodía"),
    ("prayer.asr", "asr|asar|afternoon prayer", "العصر|عصر|صلاة العصر", "asr|nachmittagsgebet", "asr|prière de l'après-midi", "asr|oración de la tarde"),
    ("prayer.maghrib", "maghrib|magrib|maghreb|mughrib|sunset prayer", "المغرب|مغرب|صلاة المغرب", "maghrib|magrib|abendgebet", "maghrib|maghreb|prière du coucher du soleil", "maghrib|magrib|magreb|oración del atardecer"),
    ("prayer.isha", "isha|ishaa|isha'a|esha|night prayer", "العشاء|عشاء|صلاة العشاء", "isha|ischa|nachtgebet", "isha|icha|ichaa|prière de la nuit", "isha|isa|oración de la noche"),
    ("prayer.ring", "ring for prayers|ring for prayer|ring at prayer times|ring at the prayer times|call me for prayer|call me for prayers|call me to prayer|remind me to pray|remind me of the prayers|remind me of prayers|remind me of prayer times|turn on the adhan|adhan on|adhan|azan|play the adhan|wake me for fajr",
     "نبهني للصلاة|نبهني لأوقات الصلاة|ذكرني بالصلاة|ذكرني بالصلوات|ذكرني بأوقات الصلاة|شغل الأذان|الأذان|أذن لي|أيقظني للفجر", "erinnere mich an das gebet|erinnere mich an die gebete|erinnere mich an die gebetszeiten|klingle zu den gebetszeiten|klingel zum gebet|adhan an|adhan",
     "rappelle-moi les prières|rappelle-moi de prier|rappelle-moi l'heure de la prière|sonne aux heures de prière|sonne pour la prière|active l'adhan|adhan", "recuérdame las oraciones|recuérdame rezar|avísame para rezar|avísame de las oraciones|suena en las horas de oración|activa el adhan|adhan"),
    ("prayer.quiet", "stop ringing for prayers|stop ringing for prayer|don't ring for prayers|do not ring for prayers|no more adhan|turn off the adhan|adhan off|stop the adhan|stop reminding me to pray|don't remind me to pray",
     "أوقف الأذان|أطفئ الأذان|لا تنبهني للصلاة|لا تذكرني بالصلاة|أوقف التنبيه للصلاة", "keine gebetserinnerung mehr|erinnere mich nicht mehr an das gebet|hör auf zu den gebeten zu klingeln|adhan aus|kein adhan mehr",
     "ne sonne plus pour les prières|ne me rappelle plus les prières|arrête l'adhan|désactive l'adhan|plus d'adhan", "deja de avisar para rezar|no suenes para las oraciones|no me recuerdes las oraciones|apaga el adhan|desactiva el adhan"),
    ("prayer.how", "how are the prayer times worked out|how are prayer times worked out|how are the prayer times calculated|how are prayer times calculated|how do you work out the prayer times|which method|which calculation method|what method do you use|which way of reckoning|how do you calculate the prayer times",
     "ما طريقة الحساب|ما هي طريقة الحساب|كيف تحسب أوقات الصلاة|كيف تحسب مواقيت الصلاة|أي طريقة حساب|بأي طريقة تحسب", "wie werden die gebetszeiten berechnet|wie berechnest du die gebetszeiten|welche methode|welche berechnungsmethode|nach welcher methode",
     "comment sont calculées les heures de prière|comment calcules-tu les heures de prière|quelle méthode|quelle méthode de calcul", "cómo se calculan los horarios de oración|cómo calculas los horarios de oración|qué método|qué método de cálculo"),
    ("prayer.method", "use *|use the *|use the * method|use * method|the * method|calculate with *|calculate by *|reckon with *|switch to *|change to *|by *|* method please",
     "استخدم *|استعمل *|احسب ب*|احسب حسب *|طريقة *|حسب *|غير إلى *", "nimm *|nimm die methode *|benutze *|verwende *|rechne mit *|rechne nach *|methode *|wechsle zu *",
     "utilise *|utiliser *|utilise la méthode *|méthode *|calcule avec *|calcule selon *|passe à *", "usa *|usar *|usa el método *|método *|calcula con *|calcula según *|cambia a *"),
    ("prayer.hanafi", "hanafi|hanafi asr|asr hanafi|asr by the hanafi school|use hanafi|hanafi school|the hanafi way", "حنفي|الحنفي|العصر حنفي|عصر حنفي|المذهب الحنفي|حسب المذهب الحنفي", "hanafi|hanafitisch|hanafitische schule|asr hanafi", "hanafite|hanafi|asr hanafite|école hanafite", "hanafí|hanafi|asr hanafí|escuela hanafí"),
    ("prayer.shafii", "shafii|shafi'i|standard asr|asr standard|majority asr|not hanafi|shafi", "شافعي|الشافعي|العصر شافعي|الجمهور|حسب الجمهور", "schafiitisch|standard asr|nicht hanafi", "chaféite|asr standard|majorité", "shafií|asr estándar|mayoría"),
    ("prayer.later", "later|after|delay", "أخر|اخر|تأخير|بعد|متأخر", "später|spaeter|verschieben|danach", "tard|après|retarde", "tarde|después|retrasa"),
    ("prayer.earlier", "earlier|before|sooner", "قدم|تقديم|قبل|أبكر|مبكر", "früher|frueher|vorher|eher", "tôt|avant|avance", "temprano|antes|adelanta"),
    ("sun.set", "sunset today|sunset tonight|what time is sunset today|when is sunset today|when does the sun set today|when does the sun go down today|when does it get dark|when is it dark|when will it be dark|when is sunset|what time is sunset|when does the sun set|when does the sun go down|sunset|sunset time|what time does it get dark|how long is it light|how long until dark",
     "متى تغرب الشمس|متى الغروب|موعد الغروب|وقت الغروب|متى يحل الظلام|متى يحل الليل|غروب الشمس|متى يظلم", "wann wird es dunkel|wann geht die sonne unter|sonnenuntergang|wann ist sonnenuntergang|um wie viel uhr wird es dunkel|wie lange ist es hell",
     "quand fait-il nuit|à quelle heure fait-il nuit|à quelle heure le soleil se couche|quand le soleil se couche|coucher du soleil|l'heure du coucher du soleil|à quelle heure il fait nuit", "cuándo anochece|a qué hora anochece|a qué hora se pone el sol|cuándo se pone el sol|puesta de sol|puesta del sol|cuándo oscurece|a qué hora oscurece"),
    ("sun.rise", "sunrise|sunrise today|when does it get light|when is sunrise|what time is sunrise|when does the sun rise|when does the sun come up|when is it light",
     "متى تشرق الشمس|متى الشروق|موعد الشروق|وقت الشروق|متى يطلع النهار", "wann wird es hell|wann geht die sonne auf|wann ist sonnenaufgang|um wie viel uhr wird es hell",
     "à quelle heure le soleil se lève|quand le soleil se lève|quand fait-il jour|à quelle heure fait-il jour|lever du soleil", "a qué hora sale el sol|cuándo sale el sol|cuándo amanece|a qué hora amanece|salida del sol"),
    # Paper: the card that brings everything back, and a sheet for the fridge.
    ("card.print", "print my card|print the card|print my recovery card|print the recovery card|print my paper key|print my card on paper|put my card on paper|print out my card|print my card out|print me my card",
     "اطبع بطاقتي|اطبع البطاقة|اطبع بطاقة الاسترجاع|اطبع لي بطاقتي", "druck meine karte|drucke meine karte|drucke meine karte aus|druck meine karte aus|meine karte ausdrucken|meine karte drucken|die karte drucken|drucke die karte aus",
     "imprime ma carte|imprimer ma carte|imprime la carte|imprime ma carte de secours|imprime-moi ma carte", "imprime mi tarjeta|imprimir mi tarjeta|imprime la tarjeta|imprime mi tarjeta de recuperación|imprímeme mi tarjeta"),
    ("print.fridge", "print for the fridge|print something for the fridge|print a sheet for the fridge|print the fridge sheet|print my week|print this week|print the week|print the week and the shopping list|a sheet for the fridge|for the fridge",
     "اطبع للثلاجة|اطبع ورقة للثلاجة|اطبع هذا الأسبوع|اطبع أسبوعي|ورقة للثلاجة", "druck was für den kühlschrank|drucke etwas für den kühlschrank|drucke für den kühlschrank|druck für den kühlschrank|kühlschrankzettel|drucke die woche|druck die woche|drucke diese woche aus|drucke meine woche",
     "imprime pour le frigo|imprime quelque chose pour le frigo|imprime la feuille du frigo|imprime la semaine|imprime cette semaine|imprime ma semaine|une feuille pour le frigo", "imprime para la nevera|imprime algo para la nevera|imprime para el frigorífico|imprime la semana|imprime esta semana|imprime mi semana|una hoja para la nevera"),
    # Units and money: "5 miles in km". A star is an amount with its unit, then the unit wanted.
    # Alarms, reminders and timers that are there already (core/alarm_talk.blood). A star is what is spoken about, then the time.
    ("alarm.word", "alarm|alarms|wakeup", "منبه|منبهات|منبها|منبهي", "wecker|alarm|weckzeit", "réveil|réveils|alarme|alarmes", "alarma|alarmas|despertador|despertadores"),
    ("remind.word", "reminder|reminders", "تذكير|تذكيرات|تذكيري", "erinnerung|erinnerungen", "rappel|rappels", "recordatorio|recordatorios|aviso"),
    ("alarm.small", "clock|clocks|my|the|for|at|to|on|set|about|next|that|this|up|it|of|o'clock|and|in|is", "الساعة|على|في|عن|ب|هذا", "um|uhr|den|die|der|das|mein|meine|meinen|für|an|auf|zu|dem|mir|von", "à|pour|mon|le|la|les|mes|de|du|d|l|au|ce|cette|h", "de|del|mi|mis|el|la|las|los|a|para|que|esta|este"),
    ("alarm.all", "all|every|everything|both", "كل|جميع|كلها|كلا", "alle|alles|beide|sämtliche", "tous|toutes|tout", "todos|todas|todo|ambas"),
    ("alarm.cancel", "cancel *|delete *|remove *|clear *|turn off *|turn * off|switch off *|switch * off|disable *|stop *|get rid of *|i don't need * anymore|i don't need * any more|i no longer need *|* off",
     "ألغ *|ألغي *|احذف *|أوقف *|أطفئ *|اطفي *|امسح *|شيل *|لا أحتاج *|إلغاء *|حذف *|وقف *|عطل *", "lösche *|lösch *|* löschen|* ausschalten|* ausmachen|* abschalten|* abstellen|schalte * aus|schalt * aus|mach * aus|mache * aus|stell * aus|stelle * aus|stell * ab|stelle * ab|schalte * ab|entferne *|brich * ab|storniere *|ich brauche * nicht mehr|* aus|* weg",
     "annule *|annuler *|annulez *|supprime *|supprimer *|supprimez *|éteins *|éteindre *|arrête *|arrêter *|désactive *|désactiver *|coupe *|enlève *|retire *|je n'ai plus besoin de *|je n'ai plus besoin du *", "cancela *|cancelar *|cancele *|borra *|borrar *|elimina *|eliminar *|quita *|quitar *|apaga *|apagar *|desactiva *|desactivar *|anula *|anular *|ya no necesito *"),
    ("alarm.change", "change * to *|move * to *|set * to *|put * to *|shift * to *|push * to *|change * for *|reset * to *", "غير * إلى *|غير * على *|غير * ل *|انقل * إلى *|اضبط * على *|اجعل * على *|خل * على *|خلي * على *|أجل * إلى *|بدل * إلى *",
     "stell * auf *|stelle * auf *|änder * auf *|ändere * auf *|verschieb * auf *|verschiebe * auf *|verleg * auf *|verlege * auf *|setz * auf *|setze * auf *|mach * auf *|* auf * stellen|* auf * ändern|* auf * verschieben|* auf * verlegen|* auf *",
     "change * à *|change * pour *|changer * à *|mets * à *|mettez * à *|mettre * à *|déplace * à *|décale * à *|règle * à *|régler * à *|règle * sur *|repousse * à *|avance * à *|passe * à *", "cambia * a *|cambia * para *|cambiar * a *|mueve * a *|mover * a *|pon * a *|poner * a *|pasa * a *|pon * para *|atrasa * a *|adelanta * a *|retrasa * a *"),
    ("alarm.instead", "wake me * instead|wake me up * instead|remind me * instead|ring * instead|* instead|make it *|make that *|rather *|better *|no at *|no make it *|actually make it *|actually at *|change it to *|move it to *|set it to *", "بل *|اجعله *|اجعلها *|خليه *|خليها *|غيره إلى *|غيرها إلى *|* بدلا من ذلك|* بدل ذلك",
     "doch um *|lieber um *|doch lieber um *|doch erst um *|doch erst *|weck mich doch um *|weck mich lieber um *|weck mich lieber *|erinnere mich lieber um *|erinnere mich lieber *|erinnere mich doch um *|mach * daraus|mach lieber *|änder es auf *|ändere es auf *|stell ihn auf *|stelle ihn auf *|verschieb es auf *|verschiebe es auf *|lieber *",
     "plutôt à *|plutôt *|réveille-moi plutôt à *|rappelle-moi plutôt à *|réveille-moi plutôt *|rappelle-moi plutôt *|finalement à *|mets-le à *|change-le à *|* plutôt", "mejor a las *|mejor a la *|mejor *|despiértame mejor a las *|recuérdame mejor a las *|ponla a las *|ponlo a las *|cámbiala a las *|cámbialo a las *|* mejor"),
    ("alarm.skip", "no alarm tomorrow|no alarm tomorrow morning|skip the alarm tomorrow|skip my alarm tomorrow|skip tomorrow's alarm|skip the next alarm|don't wake me tomorrow|do not wake me tomorrow|don't wake me up tomorrow|turn off the alarm for tomorrow|turn the alarm off for tomorrow|turn off my alarm for tomorrow|cancel the alarm for tomorrow|cancel my alarm for tomorrow|cancel tomorrow's alarm|i want to sleep in tomorrow|let me sleep in tomorrow|let me sleep tomorrow",
     "لا توقظني غدا|لا منبه غدا|بدون منبه غدا|لا تصحيني بكرا|ألغ منبه الغد|أوقف منبه الغد|دعني أنام غدا", "morgen kein wecker|kein wecker morgen|weck mich morgen nicht|wecke mich morgen nicht|morgen nicht wecken|lass mich morgen ausschlafen|ich will morgen ausschlafen|ich möchte morgen ausschlafen|wecker morgen aus|mach den wecker morgen aus|schalte den wecker für morgen aus|schalte den wecker morgen aus|wecker für morgen ausschalten",
     "pas de réveil demain|pas de réveil demain matin|ne me réveille pas demain|ne me réveillez pas demain|annule le réveil de demain|laisse-moi dormir demain|je veux dormir demain|je veux faire la grasse matinée demain", "mañana sin alarma|sin alarma mañana|no me despiertes mañana|mañana no me despiertes|cancela la alarma de mañana|quita la alarma de mañana|déjame dormir mañana|quiero dormir mañana"),
    ("alarm.list", "what alarms do i have|which alarms do i have|what alarms are set|which alarms are set|show my alarms|show me my alarms|list my alarms|my alarms|do i have an alarm|do i have an alarm set|do i have an alarm tomorrow|is my alarm set|is my alarm on|is the alarm set|is the alarm on|is there an alarm set|when is my alarm|when is my next alarm|when is the next alarm|what time is my alarm|what time is my alarm set for|what time is the alarm set for|when does my alarm ring|when does my alarm go off|when does the alarm go off|when will you wake me|when will you wake me up|when do you wake me",
     "ما المنبهات التي عندي|ما هي منبهاتي|منبهاتي|اعرض منبهاتي|هل عندي منبه|هل المنبه مضبوط|هل يوجد منبه|متى المنبه|متى يرن المنبه|على أي ساعة المنبه|متى ستوقظني|متى توقظني", "welche wecker habe ich|welche wecker sind gestellt|meine wecker|zeig meine wecker|zeig mir meine wecker|habe ich einen wecker|habe ich einen wecker gestellt|ist mein wecker gestellt|ist der wecker gestellt|ist der wecker an|ist mein wecker an|wann klingelt mein wecker|wann klingelt der wecker|auf wann ist mein wecker gestellt|auf wann ist der wecker gestellt|wann weckst du mich|wann wecken sie mich|wann ist mein wecker",
     "quels réveils ai-je|quelles alarmes ai-je|mes réveils|mes alarmes|montre mes alarmes|montre-moi mes alarmes|montre mes réveils|est-ce que j'ai un réveil|ai-je un réveil|est-ce que mon réveil est mis|est-ce que le réveil est mis|mon réveil est mis|à quelle heure est mon réveil|à quelle heure sonne mon réveil|à quelle heure sonne le réveil|quand sonne mon réveil|quand sonne le réveil|à quelle heure tu me réveilles", "qué alarmas tengo|cuáles alarmas tengo|mis alarmas|muestra mis alarmas|muéstrame mis alarmas|tengo alarma|tengo una alarma|tengo alguna alarma|está puesta la alarma|está puesta mi alarma|está activada la alarma|cuándo suena mi alarma|cuándo suena la alarma|a qué hora suena mi alarma|a qué hora suena la alarma|a qué hora está la alarma|a qué hora está mi alarma|a qué hora me despiertas|cuándo me despiertas"),
    ("remind.list", "what reminders do i have|which reminders do i have|my reminders|show my reminders|show me my reminders|list my reminders|what are my reminders|do i have reminders|do i have any reminders|when is my next reminder|when is the next reminder|what will you remind me of|what will you remind me about|what do you remind me of",
     "ما التذكيرات التي عندي|ما هي تذكيراتي|تذكيراتي|اعرض تذكيراتي|هل عندي تذكيرات|بماذا ستذكرني|متى التذكير القادم", "welche erinnerungen habe ich|meine erinnerungen|zeig meine erinnerungen|zeig mir meine erinnerungen|habe ich erinnerungen|woran erinnerst du mich|woran erinnern sie mich|wann ist die nächste erinnerung",
     "quels rappels ai-je|mes rappels|montre mes rappels|montre-moi mes rappels|est-ce que j'ai des rappels|ai-je des rappels|quand est le prochain rappel|de quoi vas-tu me rappeler", "qué recordatorios tengo|mis recordatorios|muestra mis recordatorios|muéstrame mis recordatorios|tengo recordatorios|tengo algún recordatorio|cuándo es el próximo recordatorio|qué me vas a recordar"),
    ("timer.left", "how much time is left|how much time left|how much time do i have left|how much is left on the timer|how much time is left on the timer|how much longer|how much longer on the timer|how long is left|how long left|how long is left on the timer|how long left on the timer|time left|what's left on the timer|when is the timer done|when does the timer end|when does the timer go off|how is the timer doing|check the timer",
     "كم بقي من الوقت|كم باقي من الوقت|كم الوقت المتبقي|كم بقي على المؤقت|كم باقي على المؤقت|كم بقي|كم باقي|الوقت المتبقي|متى ينتهي المؤقت", "wie viel zeit ist noch|wie viel zeit bleibt|wie viel zeit bleibt noch|wie viel zeit habe ich noch|wie lange noch|wie lange läuft der timer noch|wie lange geht der timer noch|wie lange dauert es noch|wie viel ist noch auf dem timer|was sagt der timer|wann ist der timer fertig|wann ist der timer um|restzeit",
     "combien de temps reste-t-il|combien de temps il reste|il reste combien de temps|combien de temps encore|combien reste-t-il|combien de temps reste-t-il sur le minuteur|il reste combien|temps restant|quand se termine le minuteur|où en est le minuteur", "cuánto tiempo queda|cuánto queda|cuánto falta|cuánto tiempo falta|cuánto tiempo me queda|cuánto le queda al temporizador|cuánto queda en el temporizador|tiempo restante|cuándo termina el temporizador"),
    ("timer.stop", "stop the timer|stop timer|stop my timer|pause the timer|pause timer|pause my timer|hold the timer|cancel the timer|cancel timer|cancel my timer|turn off the timer|turn the timer off|end the timer", "أوقف المؤقت|وقف المؤقت|أوقف المؤقت مؤقتا|ألغ المؤقت|أطفئ المؤقت|جمد المؤقت", "stopp den timer|stoppe den timer|timer stoppen|timer stopp|timer stop|halte den timer an|halt den timer an|timer anhalten|pausiere den timer|timer pausieren|timer pause|mach den timer aus|timer aus|schalte den timer aus|brich den timer ab|timer abbrechen|beende den timer",
     "arrête le minuteur|arrêter le minuteur|arrêtez le minuteur|stoppe le minuteur|mets le minuteur en pause|pause minuteur|suspends le minuteur|annule le minuteur|éteins le minuteur|coupe le minuteur", "para el temporizador|parar el temporizador|detén el temporizador|detener el temporizador|pausa el temporizador|pon en pausa el temporizador|cancela el temporizador|apaga el temporizador"),
    # Said to a timer that runs or was just made, and to nothing else: "pause it", "stopp".
    ("timer.stop.it", "pause it|stop it|pause|stop|pause that|stop that|hold it|hold on", "وقف|أوقف|أوقفه|وقفه|ستوب|بس", "stopp|stop|stopp ihn|stoppe ihn|halt ihn an|halte ihn an|anhalten|pause|pausieren|mach pause", "arrête|arrête-le|arrêtez|stop|pause|mets en pause|mets-le en pause", "para|páralo|detenlo|stop|pausa|ponlo en pausa|pare|párelo"),
    ("timer.go", "start the timer|start timer|start my timer|resume the timer|resume timer|continue the timer|continue timer|unpause the timer|go on with the timer", "شغل المؤقت|ابدأ المؤقت|تابع المؤقت|أكمل المؤقت|استأنف المؤقت", "starte den timer|start den timer|timer starten|timer start|timer weiter|timer fortsetzen|lass den timer weiterlaufen|mach mit dem timer weiter|setz den timer fort|setze den timer fort",
     "démarre le minuteur|démarrer le minuteur|lance le minuteur|relance le minuteur|reprends le minuteur|continue le minuteur", "inicia el temporizador|iniciar el temporizador|arranca el temporizador|sigue con el temporizador|continúa el temporizador|reanuda el temporizador"),
    ("timer.again", "restart the timer|restart timer|start the timer again|start the timer over|reset the timer|run the timer again|the same timer again", "أعد المؤقت|ابدأ المؤقت من جديد|شغل المؤقت مرة أخرى|أعد تشغيل المؤقت", "starte den timer neu|timer neu starten|timer neu|timer noch einmal|timer nochmal|starte den timer noch einmal|setz den timer zurück|setze den timer zurück|timer zurücksetzen",
     "redémarre le minuteur|recommence le minuteur|remets le minuteur à zéro|relance le minuteur depuis le début", "reinicia el temporizador|reiniciar el temporizador|pon el temporizador de nuevo|empieza el temporizador de nuevo|otra vez el temporizador"),
    ("timer.more", "add * to the timer|add * to my timer|add * more|add *|give me * more|give it * more|* more on the timer|* more|another *|* longer|extend the timer by *|extend it by *|plus *", "أضف * إلى المؤقت|زد المؤقت *|زد *|أضف *|* أخرى|* إضافية|زيد *|أعطني * أخرى", "noch *|* mehr|* länger|gib mir noch *|verlängere den timer um *|verlängere um *|timer um * verlängern|füge * hinzu|mach * mehr|plus *|weitere *",
     "ajoute * au minuteur|ajoute *|encore *|* de plus|* supplémentaires|prolonge de *|prolonge le minuteur de *|donne-moi encore *|plus *", "añade * al temporizador|añade *|agrega *|suma *|* más|otros *|dame * más|alarga el temporizador *|más *"),
    # What day a date falls on, the days between two, the number of the week (core/dates.blood).
    ("date.day", "what day is *|what day was *|what day will * be|what day of the week is *|what day of the week was *|which day is *|which day of the week is *|on what day is *|what weekday is *|what day does * fall on",
     "أي يوم هو *|أي يوم يصادف *|في أي يوم يصادف *|ما هو يوم *|أي يوم كان *", "welcher tag ist *|welcher wochentag ist *|welcher tag war *|welcher wochentag war *|an welchem tag ist *|auf welchen tag fällt *|was für ein tag ist *|was für ein wochentag ist *",
     "quel jour est *|quel jour était *|quel jour sera *|quel jour tombe *|quel jour de la semaine est *", "qué día es *|qué día fue *|qué día cae *|en qué día cae *|qué día de la semana es *"),
    ("date.between", "how many days between * and *|how many days are between * and *|how many days are there between * and *|days between * and *|how many days from * to *|how long from * to *|how long is it from * to *",
     "كم يوما بين * و *|كم يوما بين * و*|كم يوم بين * و *|كم يوم بين * و*|كم يوما من * إلى *", "wie viele tage zwischen * und *|wie viele tage liegen zwischen * und *|wie viele tage sind es zwischen * und *|wie viele tage sind es von * bis *|wie viele tage von * bis *|tage zwischen * und *",
     "combien de jours entre * et *|combien de jours y a-t-il entre * et *|combien de jours du * au *", "cuántos días entre * y *|cuántos días hay entre * y *|cuántos días hay de * a *|cuántos días van de * a *"),
    ("date.week", "what week is it|what week number is it|which week is it|what is the week number|week number|calendar week|what calendar week is it", "في أي أسبوع نحن|ما رقم الأسبوع|رقم الأسبوع", "welche kalenderwoche haben wir|welche kw haben wir|welche woche haben wir|kalenderwoche|welche kalenderwoche ist|welche kw ist|welche kalenderwoche ist es",
     "quelle semaine sommes-nous|en quelle semaine sommes-nous|on est quelle semaine|numéro de semaine|quel est le numéro de la semaine", "qué semana es|en qué semana estamos|número de semana|qué número de semana es"),
    # Where the car stands (core/dates.blood).
    ("car.said", "my car is *|the car is *|i parked *|i parked the car *|i parked my car *|we parked *|we parked the car *|my car is parked *|the car is parked *", "سيارتي *|السيارة *|ركنت السيارة *|ركنت سيارتي *|أوقفت السيارة *|أوقفت سيارتي *", "mein auto steht *|das auto steht *|unser auto steht *|ich habe * geparkt|wir haben * geparkt|mein auto ist *|das auto ist *|ich parke *",
     "ma voiture est *|la voiture est *|notre voiture est *|je suis garé *|je suis garée *|j'ai garé la voiture *|j'ai garé ma voiture *|ma voiture est garée *", "mi coche está *|el coche está *|mi carro está *|el carro está *|he aparcado *|he aparcado el coche *|aparqué *|estacioné *|he estacionado *"),
    ("car.where", "where did i park|where did i park the car|where did i park my car|where did we park|where is my car|where's my car|where is the car|where's the car|find my car", "أين سيارتي|وين سيارتي|أين السيارة|أين ركنت السيارة|أين ركنت سيارتي|أين أوقفت السيارة|أين أوقفت سيارتي",
     "wo habe ich geparkt|wo haben wir geparkt|wo steht mein auto|wo steht das auto|wo ist mein auto|wo ist das auto|wo habe ich das auto geparkt|wo habe ich mein auto geparkt", "où suis-je garé|où suis-je garée|où je suis garé|où est ma voiture|où est la voiture|où ai-je garé la voiture|où ai-je garé ma voiture", "dónde he aparcado|dónde aparqué|dónde está mi coche|dónde está el coche|dónde está mi carro|dónde he aparcado el coche|dónde estacioné"),
    # Where things are (core/dates.blood). Two stars: the thing and the place.
    ("place.said", "my * is *|my * are *|our * is *|our * are *|the * is *|the * are *|i put * *|i left * *|i've put * *|i have put * *|i keep * *", "وضعت * *|تركت * *|حطيت * *|خبأت * *",
     "mein * ist *|meine * ist *|meine * sind *|mein * liegt *|meine * liegt *|meine * liegen *|der * ist *|die * ist *|die * sind *|das * ist *|der * liegt *|die * liegt *|die * liegen *|das * liegt *|der * steht *|die * steht *|ich habe * * gelegt|ich habe * * getan|ich habe * * gestellt|ich habe * * gelassen",
     "mon * est *|ma * est *|mes * sont *|le * est *|la * est *|les * sont *|j'ai mis * *|j'ai laissé * *|j'ai posé * *|j'ai rangé * *", "mi * está *|mis * están *|el * está *|la * está *|los * están *|las * están *|he puesto * *|he dejado * *|puse * *|dejé * *|guardé * *"),
    ("place.at", "in|on|under|behind|next|beside|inside|between|above|below|near", "في|على|تحت|خلف|وراء|بجانب|فوق|بين|داخل|قرب", "in|im|am|auf|unter|hinter|neben|beim|bei|über|zwischen|an", "dans|sur|sous|derrière|devant|au|à|chez|entre|près", "en|sobre|bajo|debajo|detrás|encima|entre|junto|dentro"),
    ("place.the", "the|my|our|a|an|to|your|his|her|mum's|dad's", "ال", "der|dem|den|die|das|meiner|meinem|meinen|meine|unserer|unserem|unseren|einer|einem", "le|la|les|l|mon|ma|mes|notre|nos|un|une|du|de", "el|la|los|las|mi|mis|nuestro|nuestra|un|una|de|del"),
    ("place.where", "where is my *|where are my *|where's my *|where did i put my *|where did i put the *|where did i leave my *|where did i leave the *|where have i put my *|where is the *|where are the *|i can't find my *|i can't find the *|i cannot find my *|i lost my *|i've lost my *|have you seen my *", "أين وضعت *|أين تركت *|أين *|وين *|لا أجد *|أضعت *|ضيعت *|لا أستطيع أن أجد *",
     "wo ist mein *|wo ist meine *|wo sind meine *|wo ist der *|wo ist die *|wo ist das *|wo sind die *|wo habe ich meine * hingelegt|wo habe ich meinen * hingelegt|wo habe ich mein * hingelegt|wo habe ich die * hingelegt|wo habe ich den * hingelegt|wo liegt mein *|wo liegt meine *|wo liegen meine *|ich finde meine * nicht|ich finde meinen * nicht|ich finde mein * nicht|ich habe meine * verloren|ich habe meinen * verloren|ich suche meine *|ich suche meinen *|ich suche mein *",
     "où est mon *|où est ma *|où sont mes *|où est le *|où est la *|où sont les *|où ai-je mis mes *|où ai-je mis mon *|où ai-je mis ma *|où ai-je mis les *|où ai-je mis le *|où j'ai mis mes *|où j'ai mis mon *|je ne trouve pas mes *|je ne trouve pas mon *|je ne trouve pas ma *|je ne trouve plus mes *|je ne trouve plus mon *|je ne trouve plus ma *|j'ai perdu mes *|j'ai perdu mon *|j'ai perdu ma *|je cherche mes *|je cherche mon *|je cherche ma *",
     "dónde está mi *|dónde están mis *|dónde está el *|dónde está la *|dónde están los *|dónde están las *|dónde he puesto mis *|dónde he puesto mi *|dónde puse mis *|dónde puse mi *|dónde puse las *|dónde puse el *|dónde dejé mis *|dónde dejé mi *|dónde dejé las *|dónde dejé el *|no encuentro mis *|no encuentro mi *|no encuentro las *|no encuentro el *|he perdido mis *|he perdido mi *|perdí mis *|perdí mi *|busco mis *|busco mi *"),
    ("place.lost", "key|keys|glasses|spectacles|wallet|purse|passport|remote|umbrella|charger|bag|handbag|backpack|watch|ring|headphones|earphones|gloves|scarf|hat|ticket|tickets|papers|letter|hearing|dentures|teeth|stick|cane|pen|scissors|id|card", "مفاتيحي|المفاتيح|مفتاحي|المفتاح|نظارتي|النظارة|محفظتي|المحفظة|جوازي|جواز|الجواز|حقيبتي|الحقيبة|ساعتي|خاتمي|مظلتي|المظلة|الشاحن|شاحني|الريموت|عصاي|سماعاتي|سماعتي|بطاقتي",
     "schlüssel|brille|lesebrille|geldbörse|geldbeutel|portemonnaie|brieftasche|reisepass|pass|ausweis|personalausweis|fernbedienung|regenschirm|schirm|ladegerät|ladekabel|tasche|handtasche|rucksack|uhr|ring|kopfhörer|handschuhe|schal|mütze|hut|ticket|fahrkarte|papiere|brief|hörgerät|gebiss|stock|stift|schere|karte",
     "clé|clés|clef|clefs|lunettes|portefeuille|porte-monnaie|passeport|télécommande|parapluie|chargeur|sac|montre|bague|écouteurs|casque|gants|écharpe|chapeau|billet|billets|papiers|lettre|dentier|canne|stylo|ciseaux|carte",
     "llave|llaves|gafas|anteojos|lentes|cartera|billetera|monedero|pasaporte|mando|control|paraguas|cargador|bolso|bolsa|mochila|reloj|anillo|auriculares|audífonos|guantes|bufanda|gorro|sombrero|billete|billetes|papeles|carta|audífono|dentadura|bastón|bolígrafo|tijeras|dni|tarjeta"),
    ("age.born", "how old am i if i was born in *|how old am i if i was born on *|i was born in * how old am i|i was born on * how old am i|how old is someone born in *|how old is someone born on *|how old is somebody born in *|how old is somebody born on *|how old are you if you were born in *|how old is a person born in *|born in * how old|born on * how old|how old is someone who was born in *|how old is someone who was born on *",
     "كم عمري إذا ولدت في *|كم عمري إذا ولدت عام *|كم عمري إذا ولدت سنة *|ولدت في * كم عمري|ولدت عام * كم عمري|ولدت سنة * كم عمري|كم عمر من ولد في *|كم عمر من ولد عام *|كم عمر من ولد سنة *", "wie alt bin ich wenn ich * geboren bin|wie alt bin ich wenn ich * geboren wurde|ich bin * geboren wie alt bin ich|wie alt ist jemand der * geboren ist|wie alt ist jemand der * geboren wurde|wie alt ist man wenn man * geboren ist|* geboren wie alt",
     "quel âge ai-je si je suis né *|quel âge ai-je si je suis née *|je suis né * quel âge ai-je|je suis née * quel âge ai-je|quel âge a quelqu'un né *|quel âge a quelqu'un qui est né *|né * quel âge|née * quel âge", "cuántos años tengo si nací *|nací * cuántos años tengo|cuántos años tiene alguien nacido *|cuántos años tiene alguien que nació *|qué edad tengo si nací *|nací * qué edad tengo"),
    # Left to chance (core/chance.blood).
    ("chance.coin", "flip a coin|flip coin|toss a coin|coin flip|coin toss|heads or tails", "ارم عملة|ارم قطعة نقدية|ارم قطعة نقود|صورة أم كتابة|صورة ولا كتابة|طرة ولا نقش|ملك ولا كتابة", "wirf eine münze|münze werfen|münzwurf|kopf oder zahl", "lance une pièce|jette une pièce|pile ou face|tire à pile ou face", "lanza una moneda|tira una moneda|echa una moneda|cara o cruz|cara o sello"),
    ("chance.number", "a number between * and *|pick a number between * and *|choose a number between * and *|give me a number between * and *|a random number between * and *|random number between * and *|pick a number from * to *|a random number from * to *|random number from * to *",
     "رقم بين * و *|رقم بين * و*|رقما بين * و *|رقما بين * و*|اختر رقما بين * و *|اختر رقما بين * و*|رقم عشوائي بين * و *|رقم عشوائي بين * و*", "eine zahl zwischen * und *|zahl zwischen * und *|wähle eine zahl zwischen * und *|nenne eine zahl zwischen * und *|sag eine zahl zwischen * und *|nenn mir eine zahl zwischen * und *|zufallszahl zwischen * und *|eine zufallszahl zwischen * und *",
     "un nombre entre * et *|un chiffre entre * et *|choisis un nombre entre * et *|donne-moi un nombre entre * et *|un nombre au hasard entre * et *|choisis un chiffre entre * et *", "un número entre * y *|elige un número entre * y *|dame un número entre * y *|dime un número entre * y *|un número al azar entre * y *"),
    ("units.in", "* in *|* into *|* to *|convert * to *|convert * into *|how many * in *|what is * in *|how much is * in *|* in * please",
     "* إلى *|* الى *|* ب*|حول * إلى *|كم * في *|كم يساوي * ب*|كم * ب*", "* in *|* nach *|rechne * in * um|wie viel sind * in *|wie viele * in *|was sind * in *",
     "* en *|convertis * en *|combien de * dans *|combien font * en *|combien fait * en *", "* en *|* a *|convierte * a *|convierte * en *|cuántos * en *|cuánto es * en *|cuántos * hay en *"),
    # Routines (core/routine.blood). "routine.word" says that a line is about one; the kinds have steps to begin with.
    ("routine.word", "routine|routines", "روتين|الروتين|روتيني", "routine|routinen|tagesroutine|morgenroutine|abendroutine|schlafroutine|lernroutine", "routine|routines", "rutina|rutinas"),
    ("routine.kind.morning", "morning|mornings", "الصباح|صباحي|الصباحي|صباح", "morgenroutine|morgen|morgens", "matin|matinale|matins", "mañana|mañanas|matutina"),
    ("routine.kind.bedtime", "bedtime|kids bedtime|children's bedtime", "نوم|النوم|نوم الأطفال", "schlafroutine|schlafenszeit|zubettgehen|einschlafen", "coucher", "dormir|acostarse"),
    ("routine.kind.evening", "evening|evenings|night|nightly", "المساء|مسائي|المسائي|مساء", "abendroutine|abend|abends", "soir|soirée", "noche|noches|nocturna|tarde"),
    ("routine.kind.study", "study|studying|homework|learning|work|focus", "الدراسة|دراسة|المذاكرة|مذاكرة|الواجب|العمل", "lernroutine|lernen|hausaufgaben|arbeit|arbeiten", "devoirs|étude|études|travail|révision|révisions", "estudio|estudiar|deberes|trabajo"),
    ("routine.day", "daily|day|everyday|good|new|simple|healthy|better|kids|children|child|son|daughter|family|me|us|today", "يومي|اليومي|اليوم|جيد|بسيط|صحي|أطفالي|للأطفال|الأطفال|لي", "tagesroutine|tägliche|täglichen|gute|neue|einfache|gesunde|tag|kinder|kind|familie|mich|uns|heute|gemacht|erledigt|geschafft", "quotidienne|jour|bonne|nouvelle|simple|saine|enfants|enfant|famille|moi|nous|aujourd'hui", "diaria|día|buena|nueva|simple|sencilla|saludable|niños|hijos|familia|mí|nosotros|hoy"),
    ("routine.verb", "make|make me|build|build me|help me|help me build|help me make|help me with|help me create|create|create me|plan|plan me|set up|start a|start a new|design|organise|organize|show|show me|open|i need|give me|let's make|let's build|have",
     "اعمل|اعمل لي|اصنع|اصنع لي|ساعدني في|ساعدني على|ساعدني|بناء|ابن|ابن لي|أنشئ|خطط|نظم|تنظيم|عمل|أرني|احتاج|احتاج إلى", "mach|mach mir|mache|baue|bau|bau mir|erstelle|erstell|erstell mir|plane|hilf mir bei|hilf mir mit|hilf mir|zeig|zeig mir|öffne|ich brauche|gib mir",
     "fais|fais-moi|crée|crée-moi|aide-moi à créer|aide-moi à faire|aide-moi avec|aide-moi à construire|aide-moi|construis|organise|planifie|montre|montre-moi|ouvre|il me faut|j'ai besoin", "haz|hazme|crea|créame|ayúdame con|ayúdame a crear|ayúdame a hacer|ayúdame a construir|ayúdame|organiza|planifica|muestra|muéstrame|abre|necesito|dame"),
    ("routine.with", "with", "مع|من", "mit", "avec", "con"),
    ("routine.at", "at|every|each|from", "الساعة|كل|في الساعة", "um|jeden|jede|ab", "à|chaque|tous", "a las|cada|todos|a"),
    ("routine.for", "for|to|of|the|in|about", "ل|عن|في", "für|zum|am|im|zur", "pour|du|de|de la|le|la|des|au", "para|de|de la|por la|la|el|del"),
    ("routine.new", "help me get organised|help me get organized|help me organise my day|help me organize my day|organise my day|organize my day|help me organise my life|help me organize my life|i need structure|i need more structure|i want better habits|help me build better habits|help me build good habits|help me with my habits|help me build a habit|help me build habits|structure my day|help me structure my day",
     "ساعدني في تنظيم يومي|ساعدني على تنظيم يومي|نظم يومي|ساعدني في تنظيم حياتي|أريد عادات أفضل|ساعدني في بناء عادات جيدة|ساعدني في بناء عادة", "hilf mir meinen tag zu organisieren|strukturiere meinen tag|organisiere meinen tag|ich brauche mehr struktur|ich brauche struktur|hilf mir bei meinen gewohnheiten|ich will bessere gewohnheiten|hilf mir mein leben zu organisieren",
     "aide-moi à organiser ma journée|organise ma journée|aide-moi à organiser ma vie|j'ai besoin de structure|je veux de meilleures habitudes|aide-moi à prendre de bonnes habitudes", "ayúdame a organizar mi día|organiza mi día|ayúdame a organizar mi vida|necesito estructura|quiero mejores hábitos|ayúdame a crear buenos hábitos|ayúdame con mis hábitos"),
    # A new thing hung on something the person does anyway: that, and what is new.
    # Said for one day too: Heme asks. With "every day", or a number of minutes, it is one.
    ("routine.habit", "after * i want to *|after * i will *|after * i would like to *|after * i'd like to *|i want to * after *|i will * after *|i would like to * after *|i'd like to * after *",
     "بعد * أريد أن *|بعد * سوف *|بعد * أود أن *|أريد أن * بعد *|أود أن * بعد *",
     "nach dem * will ich *|nach dem * möchte ich *|nach der * will ich *|nach der * möchte ich *|nach * will ich *|nach * möchte ich *|ich will nach dem * *|ich möchte nach dem * *|ich will nach der * *|ich möchte nach der * *",
     "après le * je veux *|après * je veux *|après le * je voudrais *|après * je voudrais *|je veux * après le *|je veux * après *|je voudrais * après le *|je voudrais * après *",
     "después de * quiero *|después del * quiero *|después de * voy a *|quiero * después de *|quiero * después del *"),
    ("routine.habit.day", "every day after * i want to *|every day after * i will *|every day after * remind me to *|after * i want to * every day|i want to * every day after *|i will * every day after *|remind me to * every day after *|every day after * *",
     "كل يوم بعد * أريد أن *|كل يوم بعد * سوف *|أريد أن * كل يوم بعد *|ذكرني أن * كل يوم بعد *|بعد * أريد أن * كل يوم",
     "jeden tag nach dem * will ich *|jeden tag nach dem * möchte ich *|jeden tag nach der * will ich *|jeden tag nach * will ich *|ich will jeden tag nach dem * *|ich möchte jeden tag nach dem * *|ich will jeden tag nach der * *|nach dem * will ich jeden tag *|nach dem * möchte ich jeden tag *",
     "chaque jour après le * je veux *|tous les jours après le * je veux *|chaque jour après * je veux *|je veux * chaque jour après le *|je veux * tous les jours après le *|je voudrais * chaque jour après le *|après le * je veux * chaque jour|après le * je veux * tous les jours",
     "cada día después de * quiero *|cada día después del * quiero *|todos los días después de * quiero *|quiero * cada día después de *|quiero * todos los días después de *|quiero * todos los días después del *|después de * quiero * cada día|después de * quiero * todos los días"),
    ("routine.cue", "after *|do it after *|put it after *", "بعد *", "nach dem *|nach der *|nach *", "après le *|après la *|après *", "después de *|después del *"),
    # What people do anyway, day after day: only after these is a wish a habit and not an errand.
    ("routine.anchor", "breakfast|my breakfast|lunch|my lunch|dinner|my dinner|supper|coffee|my coffee|my morning coffee|the morning coffee|tea|waking up|i wake up|getting up|i get up|brushing my teeth|i brush my teeth|brushing teeth|my shower|the shower|a shower|showering|i shower|school|work|i get home|getting home|coming home|i come home|putting the kids to bed|the kids are in bed|fajr|dhuhr|asr|maghrib|isha|the prayer|praying|every meal|each meal|meals|bed time|bedtime",
     "الفطور|الإفطار|فطوري|الغداء|العشاء|القهوة|قهوتي|الشاي|الاستيقاظ|أن أستيقظ|تنظيف أسناني|الاستحمام|المدرسة|العمل|العودة إلى البيت|الصلاة|الفجر|الظهر|العصر|المغرب|كل وجبة", "frühstück|mittagessen|abendessen|kaffee|tee|aufstehen|aufwachen|zähneputzen|duschen|dusche|schule|arbeit|heimkommen|gebet|essen",
     "petit déjeuner|petit-déjeuner|déjeuner|dîner|café|thé|réveil|m'être levé|brossage des dents|douche|la douche|école|l'école|travail|le travail|prière|la prière", "desayuno|desayunar|almuerzo|almorzar|comida|comer|cena|cenar|café|té|levantarme|despertarme|cepillarme los dientes|la ducha|ducha|ducharme|la escuela|escuela|el trabajo|trabajo|trabajar|la oración"),
    ("routine.minutes", "minute|minutes|min|mins", "دقيقة|دقائق|دقيقه", "minute|minuten|min", "minute|minutes|min", "minuto|minutos|min"),
    ("routine.begin", "start|begin|do|let's do|let's start|run", "ابدأ|لنبدأ", "starte|start|beginne|los mit", "commence|démarre|lance|on commence", "empieza|empezar|comienza|inicia|empecemos"),
    ("routine.did", "i did|i finished|i have done|i've done|i completed|i already did", "فعلت|أنهيت|أكملت|لقد فعلت", "ich habe|hab ich", "j'ai fait|j'ai fini|j'ai terminé", "hice|ya hice|he hecho|he terminado|terminé"),
    ("routine.done", "done|next|finished|i did it|did it|that's done|i'm done|ok next|next step|next one|what's next", "تم|التالي|انتهيت|فعلتها|خلصت|الخطوة التالية", "fertig|weiter|nächster|nächstes|erledigt|geschafft|nächster schritt|was kommt jetzt", "fini|fait|terminé|suivant|c'est fait|étape suivante|et après", "hecho|listo|siguiente|terminado|ya está|ya lo hice|siguiente paso"),
    ("routine.skip", "skip|skip it|skip this|skip this one|not this one|not today", "تخط|تخطها|تجاوز|ليس اليوم", "überspringen|überspring es|auslassen|heute nicht", "passe|passer|saute|pas celle-ci|pas aujourd'hui", "saltar|sáltalo|salta|esto no|hoy no"),
    ("routine.stop", "stop|stop it|enough|that's enough|stop the routine|stop here", "توقف|يكفي|كفى|أوقف", "stopp|stop|genug|aufhören|das reicht", "arrête|stop|assez|ça suffit", "para|parar|basta|es suficiente|detente"),
    ("routine.short", "short day|a short day|short today|only the short one|the short one|the short routine|make it short|i have no time today|i don't have time today|bad day|it's a bad day|i'm tired today|i am tired today|i'm exhausted|i'm sick today|i am sick today",
     "يوم قصير|لا وقت لدي اليوم|أنا متعب اليوم|أنا مريض اليوم|يوم سيئ|القصير فقط", "kurzer tag|ich habe heute keine zeit|ich bin heute müde|schlechter tag|nur die kurze|ich bin heute krank", "journée courte|je n'ai pas le temps aujourd'hui|je suis fatigué aujourd'hui|je suis fatiguée aujourd'hui|mauvaise journée|la version courte|je suis malade aujourd'hui", "día corto|hoy no tengo tiempo|hoy estoy cansado|hoy estoy cansada|mal día|la corta|hoy estoy enfermo|hoy estoy enferma"),
    ("routine.how", "how am i doing|how am i doing with my routine|how is my routine going|how's my routine going|how often did i do my routine|how are my routines going|how is it going with my routine", "كيف أدائي|كيف يسير روتيني|كم مرة فعلت روتيني", "wie läuft meine routine|wie läuft es mit meiner routine|wie mache ich mich|wie oft habe ich meine routine gemacht", "comment va ma routine|où en est ma routine|comment je m'en sors", "cómo va mi rutina|cómo voy|cómo voy con mi rutina"),
    ("routine.missed", "i missed my routine|i missed it yesterday|i missed yesterday|i missed a day|i missed two days|i missed a week|i forgot my routine|i forgot my routine yesterday|i broke my streak|i lost my streak|i failed|i failed again|i skipped yesterday",
     "فاتني روتيني|فاتني يوم|فاتني أمس|نسيت روتيني|فشلت", "ich habe gestern ausgelassen|ich habe meine routine vergessen|ich habe einen tag verpasst|ich habe es nicht geschafft|ich habe versagt", "j'ai raté ma routine|j'ai manqué un jour|j'ai raté hier|j'ai oublié ma routine|j'ai échoué", "me salté mi rutina|me salté un día|olvidé mi rutina|ayer no lo hice|he fallado|fallé"),
]
ROWS += THINGS

# What people want to do again and again, to leave, or to measure (core/habit_words.blood).
def habit_week(n):
    """The ways to say "N times a week", without a star: the kernel looks for them inside a sentence."""
    en = {1: ["once a week", "one time a week", "every week", "each week", "weekly", "once every week"], 2: ["twice a week", "twice weekly", "twice every week", "twice per week"]}.get(n, [])
    de = {1: ["jede woche", "einmal die woche", "einmal pro woche", "einmal in der woche", "wöchentlich"]}.get(n, [])
    ar = {1: ["كل أسبوع", "أسبوعيا", "مرة في الأسبوع", "مرة كل أسبوع"], 2: ["مرتين في الأسبوع", "مرتين أسبوعيا", "مرتين كل أسبوع", "يومين في الأسبوع"]}.get(n, [])
    fr = {1: ["chaque semaine", "toutes les semaines", "une fois par semaine"]}.get(n, [])
    es = {1: ["cada semana", "todas las semanas", "una vez por semana", "una vez a la semana", "semanalmente"]}.get(n, [])
    if n > 1:
        ens, des, frs, ess, ars = ["two", "three", "four", "five", "six"][n - 2], ["zwei", "drei", "vier", "fünf", "sechs"][n - 2], ["deux", "trois", "quatre", "cinq", "six"][n - 2], ["dos", "tres", "cuatro", "cinco", "seis"][n - 2], ["", "ثلاث", "أربع", "خمس", "ست"][n - 2]
        en += [f"{x} {w}" for x in (ens, n) for w in ("times a week", "times per week", "times every week", "times each week", "times weekly", "days a week", "days per week", "days every week")] + [f"{n}x a week", f"{n} x a week", f"{n}x per week"]
        de += [f"{x} {w}" for x in (f"{des}mal", f"{n} mal", f"{n}mal", f"{des} mal", f"an {des} tagen", f"{n}x", f"an {n} tagen") for w in ("pro woche", "die woche", "in der woche", "wöchentlich", "jede woche")]
        fr += [f"{x} {w}" for x in (frs, n) for w in ("fois par semaine", "fois la semaine", "fois chaque semaine", "jours par semaine", "jours sur sept")]
        es += [f"{x} {w}" for x in (ess, n) for w in ("veces por semana", "veces a la semana", "veces cada semana", "días a la semana", "días por semana")]
        ar += [f"{x} {w}" for x in ([ars] if ars else []) + [str(n)] for w in ("مرات في الأسبوع", "مرات أسبوعيا", "مرات كل أسبوع", "أيام في الأسبوع")]
    return (f"habit.week.{n}", "|".join(en), "|".join(ar), "|".join(de), "|".join(fr), "|".join(es))

HABITS = [habit_week(n) for n in range(1, 7)] + [
    ("habit.day", "every day|each day|every single day|daily|everyday|once a day|day by day", "كل يوم|يوميا|مرة في اليوم", "jeden tag|täglich|an jedem tag|einmal am tag|tagtäglich", "chaque jour|tous les jours|une fois par jour|au quotidien|quotidiennement", "cada día|todos los días|una vez al día|a diario|diariamente"),
    ("habit.morning", "every morning|each morning|in the mornings|every day in the morning", "كل صباح|كل يوم في الصباح", "jeden morgen|jeden tag am morgen", "chaque matin|tous les matins", "cada mañana|todas las mañanas"),
    ("habit.evening", "every evening|each evening|every night|each night|in the evenings|before bed|before going to bed|every day in the evening", "كل مساء|كل ليلة|قبل النوم", "jeden abend|jede nacht|vor dem schlafen|vor dem schlafengehen|vor dem zubettgehen", "chaque soir|tous les soirs|avant de dormir|avant de me coucher", "cada noche|todas las noches|antes de dormir|antes de acostarme"),
    # What such a sentence only begins with.
    # Asked along with it, and no part of its name.
    ("habit.along", "help me keep track|help me keep track of it|help me track it|help me stick to it|help me stay on track|help me keep it up|help me keep at it|help me do it|help me with it|help me|keep track of it|track it", "ساعدني على المتابعة|ساعدني على الالتزام|ساعدني في ذلك|ساعدني|تابع ذلك", "hilf mir dranzubleiben|hilf mir dabei|hilf mir das durchzuhalten|hilf mir durchzuhalten|hilf mir", "aide-moi à suivre|aide-moi à tenir|aide-moi à le faire|aide-moi à m'y tenir|aide-moi", "ayúdame a seguirlo|ayúdame a cumplirlo|ayúdame a mantenerlo|ayúdame con eso|ayúdame"),
    ("habit.lead", "i want to|i would like to|i'd like to|i need to|i have to|i should|i must|i will|i am going to|i'm going to|i want us to|we want to|we should|help me|help me to|let me|let's|to|the habit of|a habit of|a habit to|a new habit|start|remind me to|and|also",
     "أريد أن|أود أن|يجب أن|علي أن|ساعدني على|ساعدني أن|سوف|ذكرني أن", "ich will|ich möchte|ich muss|ich sollte|ich würde gern|ich würde gerne|wir wollen|wir möchten|hilf mir|auch|erinnere mich daran", "je veux|je voudrais|j'aimerais|je dois|j'ai besoin de|il faut que je|aide-moi à|aussi|rappelle-moi de", "quiero|quisiera|me gustaría|tengo que|debo|necesito|ayúdame a|voy a|también|recuérdame"),
    # Said to ring, or for several people: a reminder, and core/doing.blood.
    ("habit.others", "remind|reminder|reminders|alarm|wake|together|in turns|taking turns", "ذكرني|ذكرنا|تذكير|أيقظني|معا|بالتناوب", "erinnere|erinnerung|wecker|weck|wecke|zusammen|gemeinsam|abwechselnd", "rappelle|rappel|alarme|réveille|ensemble|à tour de rôle", "recuérdame|recordatorio|alarma|despiértame|juntos|juntas|por turnos"),
    # Small words inside what somebody wants reminded of (core/words_back.blood).
    ("back.small", "of|the|a|an|to|for|with|and", "في|من|إلى|على|عن|مع", "vom|von|zum|zur|beim|im|ins|mit|und|für|auf|an|am|aus|bei|ein|eine|einen", "de|du|des|d'|l'|à|a|au|aux|et|en|avec|sur|un|une|pour|chez", "de|del|al|a|y|en|con|un|una|para|por"),
    # A sentence that begins with one of these is a question, an order or a thing to show, and no habit.
    ("habit.not", "what|whats|what's|how|when|where|who|why|which|is|are|do|does|did|can|has|have|show|tell|give|play|send|open|close|turn|set|start|stop|put|print|delete|remove|share|call|phone|my|the|a|an|our|your|his|her|their|this|that|no|not|if|every|each|weather|news|widget|add|change|make",
     "ما|ماذا|كيف|متى|أين|من|لماذا|هل|كم|أرني|اعرض|افتح|أرسل|شغل|أوقف|احذف|شارك|اتصل|أضف|غير|الطقس|الأخبار", "was|wie|wann|wo|wer|warum|welche|welcher|ist|sind|hat|zeig|zeige|sag|gib|spiel|schick|schicke|öffne|schließ|stopp|lösche|teile|mein|meine|der|die|das|ein|eine|kein|keine|wetter|nachrichten|füge|ändere|mach|ruf|rufe",
     "que|quoi|comment|quand|où|qui|pourquoi|quel|quelle|quels|est|est-ce|montre|dis|donne|joue|envoie|ouvre|ferme|arrête|supprime|partage|mon|ma|mes|le|la|les|un|une|météo|ajoute|change|mets|appelle", "qué|cómo|cuándo|dónde|quién|por qué|cuál|cuánto|es|está|muestra|dime|dame|abre|cierra|envía|manda|para|borra|comparte|mi|mis|el|la|los|las|un|una|noticias|añade|cambia|pon|llama"),
    ("habit.sleep", "sleep better|i want to sleep better|help me sleep better|i sleep badly|i sleep poorly|i don't sleep well|i am sleeping badly|go to bed earlier|i want to go to bed earlier|go to sleep earlier|i want to go to sleep earlier|sleep earlier|i want to sleep earlier|sleep more|i want to sleep more|get more sleep|i want to get more sleep|i go to bed too late",
     "أريد أن أنام أفضل|نومي سيئ|لا أنام جيدا|أنام متأخرا|أريد أن أنام مبكرا|أريد أن أنام أكثر", "besser schlafen|ich will besser schlafen|ich möchte besser schlafen|ich schlafe schlecht|ich schlafe nicht gut|früher schlafen|früher ins bett|früher ins bett gehen|ich will früher ins bett|ich will früher ins bett gehen|ich möchte früher ins bett gehen|mehr schlafen|ich will mehr schlafen|ich gehe zu spät ins bett",
     "mieux dormir|je veux mieux dormir|je dors mal|je ne dors pas bien|dormir plus|je veux dormir plus|me coucher plus tôt|je veux me coucher plus tôt|je me couche trop tard", "dormir mejor|quiero dormir mejor|duermo mal|no duermo bien|dormir más|quiero dormir más|acostarme antes|quiero acostarme antes|quiero acostarme más temprano|me acuesto muy tarde"),
    ("habit.exercise", "exercise more|i want to exercise more|help me exercise more|get fit|i want to get fit|get in shape|i want to get in shape|do more sport|i want to do more sport|work out more|i want to work out more|get stronger|i want to get stronger|get fitter|i want to get fitter|be fitter|i want to be fitter|i want to be fit",
     "أريد أن أتمرن أكثر|أريد أن أمارس الرياضة|أريد أن أمارس الرياضة أكثر|أريد أن أصبح أكثر لياقة", "mehr sport|mehr sport machen|ich will mehr sport machen|ich möchte mehr sport machen|fit werden|ich will fit werden|ich möchte fit werden|fitter werden|ich will fitter werden|ich will mehr trainieren|mich mehr bewegen|mehr bewegen|mehr bewegung|ich will mich mehr bewegen|ich möchte mich mehr bewegen", "faire plus de sport|je veux faire plus de sport|je voudrais faire plus de sport|je veux être en forme|je veux faire du sport|me remettre au sport|je veux me remettre au sport|bouger plus|je veux bouger plus|je voudrais bouger plus", "hacer más ejercicio|quiero hacer más ejercicio|hacer más deporte|quiero hacer más deporte|quiero hacer deporte|ponerme en forma|quiero ponerme en forma|moverme más|quiero moverme más"),
    ("habit.phone", "less phone|less screen time|i want less screen time|spend less time on my phone|i want to spend less time on my phone|use my phone less|i want to use my phone less|i am on my phone too much|i'm on my phone too much|less time on my phone|i spend too much time on my phone",
     "أريد أن أستخدم الهاتف أقل|أستخدم هاتفي كثيرا|أريد وقتا أقل على الهاتف", "weniger handy|weniger bildschirmzeit|ich will weniger am handy sein|ich möchte weniger am handy sein|ich bin zu viel am handy|weniger zeit am handy|ich will weniger zeit am handy verbringen", "moins de téléphone|moins d'écran|moins de temps d'écran|je veux passer moins de temps sur mon téléphone|passer moins de temps sur mon téléphone|je passe trop de temps sur mon téléphone", "menos móvil|menos pantalla|quiero usar menos el móvil|usar menos el móvil|quiero pasar menos tiempo con el móvil|uso demasiado el móvil|paso demasiado tiempo con el móvil"),
    # Leaving something. After "quit.lead" only what "quit.what" has, so that "stop the music" stays an order. After "quit.open" anything.
    ("quit.lead", "stop *|quit *|give up *|i want to stop *|i want to quit *|i want to give up *|help me stop *|help me quit *|help me give up *|i stopped *|i quit *|i have stopped *|i've stopped *|i gave up *|i have quit *|no more *|i want to live without *|stop eating *|i want to stop eating *|stop drinking *|i want to stop drinking *|i stopped eating *|i stopped drinking *",
     "أريد أن أتوقف عن *|أريد أن أترك *|أريد ترك *|ساعدني على ترك *|ساعدني على الإقلاع عن *|أريد الإقلاع عن *|توقفت عن *|تركت *|أقلعت عن *", "ich will mit dem * aufhören|ich will * aufhören|ich möchte mit dem * aufhören|mit dem * aufhören|* aufhören|hilf mir mit dem * aufzuhören|ich habe mit dem * aufgehört|ich habe * aufgehört|kein * mehr|keine * mehr|nicht mehr *|ich will nicht mehr *|ich möchte nicht mehr *",
     "arrêter de *|arrêter le *|arrêter la *|arrêter l'*|je veux arrêter de *|je veux arrêter le *|je veux arrêter la *|je voudrais arrêter de *|aide-moi à arrêter de *|j'ai arrêté de *|j'ai arrêté le *|j'ai arrêté la *|ne plus *|je ne veux plus *|plus de *", "dejar de *|dejar el *|dejar la *|quiero dejar de *|quiero dejar el *|quiero dejar la *|ayúdame a dejar de *|ayúdame a dejar el *|he dejado de *|he dejado el *|dejé de *|dejé el *|no más *"),
    ("quit.open", "days without *|count the days without *|count my days without *|how long i am without *|days since i stopped *|days since i quit *", "أيام بدون *|أيام من دون *|عد الأيام بدون *", "tage ohne *|zähl die tage ohne *|zähle die tage ohne *", "jours sans *|compte les jours sans *|compter les jours sans *", "días sin *|cuenta los días sin *|contar los días sin *"),
    ("quit.what", "smoking|cigarettes|vaping|nicotine|tobacco|drinking|alcohol|wine|beer|sugar|sweets|candy|chocolate|soda|cola|fast food|junk food|snacking|coffee|caffeine|gambling|betting|biting my nails|nail biting|biting nails|weed|cannabis|drugs|social media|gaming|meat|swearing",
     "التدخين|السجائر|الشيشة|الأرجيلة|النرجيلة|الكحول|الشرب|الخمر|السكر|الحلويات|الشوكولاتة|القهوة|الوجبات السريعة|القمار|قضم أظافري|قضم الأظافر|المخدرات|اللحم", "rauchen|zigaretten|vapen|dampfen|trinken|alkohol|wein|bier|zucker|süßes|süßigkeiten|schokolade|cola|fast food|naschen|kaffee|glücksspiel|spielsucht|nägel kauen|nägelkauen|kiffen|cannabis|drogen|social media|fleisch|fluchen",
     "fumer|cigarette|cigarettes|tabac|vapoter|boire|alcool|vin|bière|sucre|sucreries|bonbons|chocolat|soda|cola|fast food|grignoter|café|jeux d'argent|me ronger les ongles|cannabis|drogue|réseaux sociaux|viande", "fumar|cigarrillos|tabaco|vapear|beber|alcohol|vino|cerveza|azúcar|dulces|chocolate|refrescos|comida rápida|comida basura|picar|café|apostar|juego|morderme las uñas|marihuana|drogas|redes sociales|carne"),
    # Whoever drinks a lot every day can fall ill when they stop at once: the answer says so.
    ("quit.alcohol", "drinking|alcohol|wine|beer", "الكحول|الشرب|الخمر", "trinken|alkohol|wein|bier", "boire|alcool|vin|bière", "beber|alcohol|vino|cerveza"),
    ("quit.slip", "it happened|it happened again|i slipped|i slipped up|i relapsed|i had a relapse|i smoked|i smoked again|i smoked today|i had a cigarette|i drank|i drank again|i had a drink|i did it again|i gave in",
     "حدث ذلك مجددا|حدث مرة أخرى|ضعفت|دخنت|دخنت اليوم|شربت|عدت إلى التدخين", "es ist passiert|es ist wieder passiert|ich hatte einen rückfall|ich habe geraucht|ich habe wieder geraucht|ich habe getrunken|ich habe wieder getrunken|ich bin schwach geworden", "c'est arrivé|c'est arrivé encore|j'ai craqué|j'ai rechuté|j'ai fumé|j'ai fumé aujourd'hui|j'ai bu|j'ai refumé", "ha pasado|ha pasado otra vez|he recaído|recaí|he fumado|fumé|he bebido|he caído"),
    ("quit.how", "how many days without *|how many days have i gone without *|how long have i gone without *|how long without *|how many days since i stopped *|how many days since i quit *", "كم يوما بدون *|كم يوم بدون *|منذ متى بدون *", "wie viele tage ohne *|wie lange ohne *|wie lange bin ich schon ohne *", "combien de jours sans *|depuis combien de temps sans *", "cuántos días sin *|cuánto tiempo sin *|cuánto llevo sin *"),
    # Less of something: it is counted, so that the person sees it.
    ("less.of", "drink less *|eat less *|less *|cut down on *|i want to drink less *|i want to eat less *|i want to cut down on *|drink fewer *|eat fewer *|smoke fewer *|help me drink less *|help me eat less *", "أريد أن أشرب * أقل|أريد أن آكل * أقل|تقليل *|أريد تقليل *", "weniger * trinken|weniger * essen|weniger *|ich will weniger * trinken|ich will weniger * essen|ich möchte weniger * trinken|ich möchte weniger * essen",
     "boire moins de *|manger moins de *|moins de *|je veux boire moins de *|je veux manger moins de *|réduire le *|réduire la *", "beber menos *|comer menos *|menos *|quiero beber menos *|quiero comer menos *|tomar menos *|quiero tomar menos *"),
    ("less.what", "coffee|coffees|sugar|sweets|candy|chocolate|alcohol|wine|beer|beers|cigarettes|soda|cola|tea|meat|salt|snacks|fast food|junk food|cake|bread|energy drinks", "القهوة|قهوة|السكر|سكر|الحلويات|حلويات|الشوكولاتة|شوكولاتة|السجائر|سجائر|الشاي|شاي|اللحم|الملح|الخبز", "kaffee|zucker|süßes|süßigkeiten|schokolade|alkohol|wein|bier|zigaretten|cola|limonade|tee|fleisch|salz|snacks|fast food|kuchen|brot|energydrinks",
     "café|cafés|sucre|bonbons|sucreries|chocolat|alcool|vin|bière|bières|cigarettes|soda|cola|thé|viande|sel|gâteaux|pain|fast food", "café|cafés|azúcar|dulces|chocolate|alcohol|vino|cerveza|cervezas|cigarrillos|refrescos|cola|té|carne|sal|pan|comida rápida|comida basura"),
    ("less.smoke", "smoke less|i want to smoke less|help me smoke less|cut down on smoking|i want to cut down on smoking", "أريد أن أدخن أقل|أدخن أقل|تقليل التدخين", "weniger rauchen|ich will weniger rauchen|ich möchte weniger rauchen", "fumer moins|je veux fumer moins|moins fumer|je voudrais moins fumer", "fumar menos|quiero fumar menos"),
    # Things measured again and again: to begin with one, and to say what it is today.
    ("measure.make.weight", "track my weight|my weight|weight tracker|weight log|a weight log|log my weight|keep track of my weight|watch my weight|weigh myself|lose weight|i want to lose weight|help me lose weight|gain weight|i want to gain weight|write down my weight",
     "تتبع وزني|وزني|سجل وزني|أريد أن أخسر وزنا|أريد إنقاص وزني|إنقاص الوزن|أريد أن أنحف", "mein gewicht|mein gewicht verfolgen|gewicht verfolgen|gewicht aufschreiben|mein gewicht aufschreiben|gewichtstagebuch|abnehmen|ich will abnehmen|ich möchte abnehmen|zunehmen|ich will zunehmen", "mon poids|suivre mon poids|suis mon poids|noter mon poids|perdre du poids|je veux perdre du poids|je voudrais perdre du poids|maigrir|je veux maigrir", "mi peso|controlar mi peso|seguir mi peso|anotar mi peso|registrar mi peso|perder peso|quiero perder peso|bajar de peso|quiero bajar de peso|adelgazar|quiero adelgazar"),
    ("measure.make.sleep", "track my sleep|my sleep|sleep tracker|a sleep tracker|sleep log|a sleep log|sleep diary|log my sleep|keep track of my sleep|how much i sleep|how i sleep", "تتبع نومي|نومي|سجل نومي|سجل النوم", "mein schlaf|meinen schlaf verfolgen|schlaf verfolgen|schlaftagebuch|ein schlaftagebuch|schlaf aufschreiben|meinen schlaf aufschreiben", "mon sommeil|suivre mon sommeil|suis mon sommeil|noter mon sommeil|journal de sommeil", "mi sueño|seguir mi sueño|registrar mi sueño|anotar mi sueño|diario de sueño"),
    ("measure.make.pressure", "blood pressure|my blood pressure|track my blood pressure|blood pressure log|a blood pressure log|blood pressure diary|log my blood pressure|keep track of my blood pressure|write down my blood pressure", "ضغط الدم|ضغط دمي|ضغطي|تتبع ضغط الدم|سجل ضغط الدم|سجل ضغطي", "blutdruck|mein blutdruck|meinen blutdruck|blutdruck verfolgen|blutdrucktagebuch|ein blutdrucktagebuch|blutdruck aufschreiben|meinen blutdruck aufschreiben",
     "tension|ma tension|tension artérielle|ma tension artérielle|suivre ma tension|suis ma tension|noter ma tension", "presión arterial|mi presión arterial|mi tensión|tensión arterial|mi tensión arterial|controlar mi presión|controlar mi tensión|anotar mi tensión|anotar mi presión|registrar mi presión arterial"),
    ("measure.make.sugar", "blood sugar|my blood sugar|track my blood sugar|blood sugar log|a blood sugar log|log my blood sugar|glucose|my glucose|track my glucose", "سكر الدم|تتبع سكر الدم|سجل سكر الدم|سكري|قياس السكر", "blutzucker|mein blutzucker|meinen blutzucker|blutzucker verfolgen|blutzuckertagebuch|blutzucker aufschreiben", "glycémie|ma glycémie|suivre ma glycémie|suis ma glycémie|noter ma glycémie", "glucosa|mi glucosa|azúcar en sangre|mi azúcar en sangre|controlar mi glucosa|anotar mi glucosa|glucemia|mi glucemia"),
    ("measure.make.steps", "count my steps|my steps|step counter|a step counter|steps log|log my steps|keep track of my steps|track my steps", "خطواتي|تتبع خطواتي|سجل خطواتي|عداد خطوات", "meine schritte|schritte zählen|meine schritte zählen|schrittzähler|ein schrittzähler|schritte aufschreiben", "mes pas|compter mes pas|suivre mes pas|noter mes pas|podomètre", "mis pasos|contar mis pasos|seguir mis pasos|anotar mis pasos|podómetro"),
    ("measure.make.pulse", "pulse|my pulse|heart rate|my heart rate|track my pulse|track my heart rate|log my heart rate", "نبضي|تتبع نبضي|سجل نبضي", "puls|mein puls|meinen puls|puls verfolgen|puls aufschreiben", "pouls|mon pouls|suivre mon pouls|noter mon pouls", "pulso|mi pulso|mis pulsaciones|anotar mi pulso|controlar mi pulso"),
    ("measure.make.fever", "track my fever|my fever|track my temperature|body temperature|my body temperature|log my temperature|fever log|a fever log|fever diary", "تتبع حرارتي|حرارتي|سجل حرارتي|سجل الحرارة", "mein fieber|fieber aufschreiben|fiebertagebuch|körpertemperatur|meine körpertemperatur|meine temperatur aufschreiben", "ma fièvre|suivre ma fièvre|ma température|noter ma température|suivre ma température", "mi fiebre|anotar mi fiebre|mi temperatura|anotar mi temperatura|temperatura corporal"),
    ("measure.say.weight", "i weigh *|my weight is *|my weight today is *|my weight today *|today i weigh *|i weighed *|my weight *", "وزني *|أزن *|وزني اليوم *", "ich wiege *|ich wiege heute *|heute wiege ich *|mein gewicht ist *|mein gewicht *", "je pèse *|je pèse aujourd'hui *|mon poids est *|mon poids est de *|mon poids *", "peso *|hoy peso *|mi peso es *|mi peso es de *|mi peso *"),
    ("measure.say.sleep", "i slept *|i slept for *|i slept only *|last night i slept *|i got * of sleep|i have slept *", "نمت *|نمت الليلة *", "ich habe * geschlafen|ich habe nur * geschlafen|ich hab * geschlafen", "j'ai dormi *|j'ai dormi seulement *|cette nuit j'ai dormi *", "he dormido *|dormí *|anoche dormí *|he dormido solo *"),
    ("measure.say.pressure", "my blood pressure is *|my blood pressure was *|blood pressure is *|blood pressure *|my blood pressure *|my pressure is *", "ضغطي *|ضغط دمي *|ضغط الدم *", "mein blutdruck ist *|mein blutdruck war *|blutdruck *|mein blutdruck *", "ma tension est de *|ma tension est *|tension *|ma tension *|j'ai * de tension", "mi presión es *|mi presión es de *|mi presión arterial es *|mi tensión es *|mi tensión es de *|tensión *|mi tensión *|presión *"),
    ("measure.say.sugar", "my blood sugar is *|my blood sugar was *|blood sugar is *|blood sugar *|my blood sugar *|my glucose is *|glucose *", "سكر الدم *|سكري *|السكر *", "mein blutzucker ist *|mein blutzucker war *|blutzucker *|mein blutzucker *|mein zucker ist *", "ma glycémie est de *|ma glycémie est *|glycémie *|ma glycémie *", "mi glucosa es *|mi glucosa es de *|glucosa *|mi glucosa *|mi azúcar es *|mi azúcar está en *"),
    ("measure.say.pulse", "my pulse is *|my pulse was *|pulse *|my heart rate is *|heart rate *|my pulse *", "نبضي *", "mein puls ist *|mein puls war *|puls *|mein puls *", "mon pouls est de *|mon pouls est *|pouls *|mon pouls *", "mi pulso es *|mi pulso es de *|pulso *|mi pulso *"),
    ("measure.say.fever", "my temperature is *|my temperature was *|i have a fever of *|i have a temperature of *|my fever is *|i have * fever|fever *", "حرارتي *", "meine temperatur ist *|ich habe * fieber|mein fieber ist *|ich habe fieber *|fieber *", "ma température est de *|ma température est *|j'ai * de fièvre|fièvre *", "mi temperatura es *|mi temperatura es de *|tengo * de fiebre|tengo una fiebre de *|fiebre *"),
    ("measure.say.steps", "i walked * steps|i walked * steps today|today i walked * steps|i did * steps|i did * steps today|i took * steps|i took * steps today|i have walked * steps|* steps today", "مشيت * خطوة|مشيت * خطوات|مشيت اليوم * خطوة|مشيت * خطوة اليوم|* خطوة اليوم",
     "ich bin * schritte gegangen|ich bin heute * schritte gegangen|ich bin * schritte gelaufen|ich bin heute * schritte gelaufen|ich habe * schritte gemacht|ich habe heute * schritte gemacht|heute * schritte|* schritte heute", "j'ai fait * pas|j'ai fait * pas aujourd'hui|aujourd'hui j'ai fait * pas|j'ai marché * pas|j'ai marché * pas aujourd'hui|* pas aujourd'hui", "he dado * pasos|he dado * pasos hoy|hoy he dado * pasos|he caminado * pasos|he caminado * pasos hoy|he andado * pasos|di * pasos|caminé * pasos|* pasos hoy"),
    ("measure.make.reading", "track my reading|my reading|reading log|a reading log|log my reading|keep track of my reading", "سجل قراءتي|تتبع قراءتي", "mein lesetagebuch|lesetagebuch|ein lesetagebuch|aufschreiben was ich lese", "suivre ma lecture|mon journal de lecture|journal de lecture", "registrar mi lectura|mi diario de lectura|diario de lectura"),
    ("measure.make.pages", "track the pages i read|count the pages i read", "عد الصفحات التي أقرؤها", "gelesene seiten zählen", "compter les pages lues", "contar las páginas leídas"),
    ("measure.make.running", "track my runs|track my running|my runs|running log|a running log|log my runs|keep track of my runs", "تتبع جريي|سجل الجري", "meine läufe|lauftagebuch|ein lauftagebuch|läufe aufschreiben", "suivre mes courses à pied|journal de course à pied", "registrar mis carreras|diario de carreras"),
    ("measure.make.walking", "track my walks|my walks|walking log|a walking log|log my walks|keep track of my walks", "تتبع مشيي|سجل المشي", "meine spaziergänge|spaziergänge aufschreiben", "suivre mes marches|mes promenades", "registrar mis paseos|mis paseos"),
    ("measure.say.reading", "i read * minutes|i read * minutes today|today i read * minutes|i read for * minutes|i read for * minutes today|i have read * minutes|i read * min", "قرأت * دقيقة|قرأت * دقائق|قرأت اليوم * دقيقة|قرأت * دقيقة اليوم|قرأت لمدة * دقيقة",
     "ich habe * minuten gelesen|ich habe heute * minuten gelesen|heute habe ich * minuten gelesen|ich hab * minuten gelesen", "j'ai lu * minutes|j'ai lu * minutes aujourd'hui|aujourd'hui j'ai lu * minutes|j'ai lu pendant * minutes", "he leído * minutos|he leído * minutos hoy|hoy he leído * minutos|leí * minutos|he leído durante * minutos"),
    ("measure.say.pages", "i read * pages|i read * pages today|today i read * pages|i have read * pages", "قرأت * صفحة|قرأت * صفحات|قرأت اليوم * صفحة|قرأت * صفحة اليوم", "ich habe * seiten gelesen|ich habe heute * seiten gelesen|heute habe ich * seiten gelesen|ich hab * seiten gelesen", "j'ai lu * pages|j'ai lu * pages aujourd'hui|aujourd'hui j'ai lu * pages", "he leído * páginas|he leído * páginas hoy|hoy he leído * páginas|leí * páginas"),
    ("measure.say.running", "i ran * km|i ran * km today|today i ran * km|i ran * kilometers|i ran * kilometres|i ran * miles|i ran * miles today|today i ran * miles|i jogged * km|i jogged * miles|i have run * km", "ركضت * كم|ركضت * كيلومتر|ركضت * كيلومترات|جريت * كم|جريت * كيلومتر|جريت * كيلومترات|ركضت اليوم * كم",
     "ich bin * km gelaufen|ich bin heute * km gelaufen|heute bin ich * km gelaufen|ich bin * kilometer gelaufen|ich bin heute * kilometer gelaufen|ich bin * km gejoggt|ich bin * km gerannt|ich bin heute * km gejoggt", "j'ai couru * km|j'ai couru * km aujourd'hui|aujourd'hui j'ai couru * km|j'ai couru * kilomètres", "he corrido * km|he corrido * km hoy|hoy he corrido * km|corrí * km|he corrido * kilómetros|corrí * kilómetros"),
    ("measure.say.walking", "i walked * km|i walked * km today|today i walked * km|i walked * kilometers|i walked * kilometres|i walked * miles|i walked * miles today|today i walked * miles", "مشيت * كم|مشيت * كيلومتر|مشيت * كيلومترات|مشيت اليوم * كم",
     "ich bin * km gegangen|ich bin heute * km gegangen|heute bin ich * km gegangen|ich bin * km spaziert|ich bin * km gewandert|ich bin * kilometer gegangen", "j'ai marché * km|j'ai marché * km aujourd'hui|aujourd'hui j'ai marché * km|j'ai marché * kilomètres", "he caminado * km|he caminado * km hoy|hoy he caminado * km|caminé * km|he andado * km|he caminado * kilómetros"),
    # A glass drunk counts toward the day's goal.
    ("goal.water", "i drank * glass|i drank * cup of water|i drank * cups of water|i just drank * glass of water|i just drank * glasses of water|i drank * glasses of water|i drank * glass of water|i drank * glasses|i had * glasses of water|i had * glass of water|i drank * glasses of water today|i have drunk * glasses of water", "شربت * أكواب ماء|شربت * كوب ماء|شربت * أكواب من الماء|شربت * كوب من الماء|شربت * كأس ماء|شربت * كؤوس ماء",
     "ich habe * gläser wasser getrunken|ich habe * glas wasser getrunken|ich habe heute * gläser wasser getrunken|ich hab * gläser wasser getrunken|ich hab * glas wasser getrunken", "j'ai bu * verres d'eau|j'ai bu * verre d'eau|j'ai bu * verres d'eau aujourd'hui", "he bebido * vasos de agua|he bebido * vaso de agua|bebí * vasos de agua|bebí * vaso de agua|he tomado * vasos de agua|he tomado * vaso de agua"),
    ("goal.ask", "how many glasses did i drink|how many glasses did i drink today|how many glasses have i drunk|how many glasses have i drunk today|how much water did i drink|how much water did i drink today|how much water have i drunk|how much water have i drunk today|have i drunk enough|have i drunk enough water|have i drunk enough water today|did i drink enough|did i drink enough water|did i drink enough water today|how many glasses of water did i drink|how many glasses of water did i drink today|how many glasses of water have i drunk|how many glasses of water have i drunk today",
     "كم كوبا شربت|كم كوب شربت|كم شربت من الماء|كم كوب ماء شربت|هل شربت ما يكفي من الماء", "wie viele gläser habe ich getrunken|wie viel wasser habe ich getrunken|wie viel habe ich getrunken|wie viel wasser habe ich heute getrunken|habe ich genug getrunken|habe ich heute genug getrunken", "combien de verres j'ai bu|combien de verres ai-je bu|combien d'eau j'ai bu|combien d'eau ai-je bu|est-ce que j'ai assez bu|ai-je assez bu", "cuántos vasos he bebido|cuántos vasos bebí|cuánta agua he bebido|cuánta agua he tomado|cuánta agua bebí|he bebido suficiente|he bebido suficiente agua"),
    # "What day is Christmas this year": the year after a day (core/dates.blood).
    ("date.this.year", "this year", "هذا العام|هذه السنة|هذه السنه|هالسنة", "dieses jahr|in diesem jahr|heuer", "cette annee", "este ano"),
    ("date.next.year", "next year", "العام القادم|السنة القادمة|السنه القادمه|السنة الجاية", "nachstes jahr|im nachsten jahr", "l'annee prochaine|lannee prochaine", "el ano que viene|el proximo ano"),
    # "How long until the dentist": an entry of the calendar, answered with the days to it. Nothing else is answered by these.
    ("cal.until", "how long until *|how long till *|how long is it until *|how long is it till *|how long to *|how many days until *|how many days till *|how many days to *|how many days are left until *|how many days left until *|how long before *|how much longer until *",
     "كم باقي على *|كم يوم باقي على *|كم بقي على *|كم يوما على *", "wie lange noch bis zum *|wie lange noch bis zur *|wie lange bis zum *|wie lange bis zur *|wie viele tage bis zum *|wie viele tage bis zur *|wie viele tage noch bis zum *|wie lange noch bis *|wie lange bis *|wie viele tage bis *|wie viele tage noch bis *|wie lange dauert es bis *",
     "dans combien de temps *|combien de jours avant *|combien de jours jusqu'a *|combien de temps avant *|combien de temps jusqu'a *", "cuanto falta para el *|cuanto falta para la *|cuantos dias faltan para el *|cuantos dias faltan para la *|cuanto falta para *|cuantos dias faltan para *|cuanto queda para *|cuantos dias quedan para *"),
    # A plain statement of what opens something begins so: "the wifi password is …", "my PIN is …" (core/know.blood).
    ("know.plain.lead", "the|my|our|wifi|wi-fi", "كلمة|رمز|الرمز|رقم|باسورد|الباسورد", "der|die|das|mein|meine|unser|unsere|wlan|wlan-passwort", "le|la|mon|ma|notre|code|mot", "el|la|mi|nuestro|nuestra|contrasena|clave"),
    # A greeting before a sentence: "hello, who are you?" is answered as "who are you". Those of a part of the day need a comma after them.
    ("greet.lead", "hello *|hi *|hello there *|hi there *", "مرحبا *|اهلا *|أهلا *|السلام عليكم *", "hallo *|servus *|moin *", "bonjour *|salut *|coucou *", "hola *"),
    ("greet.only", "there|everyone|everybody|all|again|you|guys|folks|friend|heme|there heme", "يا|جميعا|للجميع", "zusammen|alle|ihr|du|leute", "tout le monde|a tous|vous|toi", "todos|a todos|amigo|amiga"),
    ("greet.day.lead", "good morning *|good afternoon *|good evening *", "صباح الخير *|مساء الخير *", "guten morgen *|guten tag *|guten abend *", "bonsoir *", "buenos dias *|buenas tardes *|buenas noches *"),
    # Small words between sentences when nothing asks: they change nothing (core/meant.blood). A question that waits takes them as yes or no.
    ("meant.ok", "ok|okay|okey|k|alright|all right|fine|good|great|cool|got it|i see|sure|perfect|nice|ok good|ok great|very good|understood|ok cool",
     "حسنا|حسناً|تمام|طيب|ماشي|اوكي|أوكي|جيد|ممتاز|فهمت", "ok|okay|gut|alles klar|in ordnung|prima|super|verstanden|passt|schon|sehr gut", "ok|d'accord|dac|tres bien|parfait|entendu|super|compris|bien", "ok|vale|bien|de acuerdo|perfecto|genial|entendido|muy bien|bueno"),
    ("meant.drop", "not now|nevermind|never mind|forget it|forget that|forget about it|leave it|skip it|maybe later|not today|no need|nothing|cancel that|no forget it|not right now",
     "ليس الآن|ليس الان|لا يهم|انس الأمر|انس الامر|انسى|انساها|خلاص|مش مهم|ربما لاحقا|لا شيء", "nicht jetzt|vergiss es|egal|lass es|lass mal|schon gut|vielleicht spater|ein andermal|nichts|jetzt nicht", "pas maintenant|laisse tomber|oublie|oublie ca|tant pis|peut-etre plus tard|rien|une autre fois", "ahora no|olvidalo|dejalo|no importa|da igual|quizas mas tarde|nada|otro dia"),
    ("meant.snooze", "snooze|snooze it|snooze that", "غفوة|أجل|اجل", "schlummern|snooze|schlummer", "rappel|repeter|snooze", "posponer|pospon|snooze"),
    ("timer.pause.word", "pause|hold", "جمد|مؤقتا", "pausiere|pausieren|pause|anhalten|an|halte|halt", "pause|suspends", "pausa"),
    # Colours that no thing can have: its colours come from the look (core/meant.blood answers them), and the words beside them.
    ("colour.none", "blue|purple|violet|pink|brown|black|cyan|turquoise|navy|magenta|lilac|teal|beige|gold|golden|silver|indigo", "أزرق|ازرق|زرقاء|بنفسجي|وردي|زهري|بني|أسود|اسود|سوداء|ذهبي|فضي|بالأزرق|بالازرق",
     "blau|blaue|blauen|blauer|lila|violett|rosa|pink|braun|schwarz|turkis|golden|silbern", "bleu|bleue|bleus|violet|violette|rose|marron|brun|noir|noire|turquoise|dore|argente", "azul|morado|violeta|rosa|rosado|marron|negro|negra|turquesa|dorado|plateado"),
    # The colours a thing can have (ASK_PAINT in core/maker.blood), by the English word the maker reads.
    ("colour.is.red", "red", "أحمر|احمر|حمراء|بالأحمر|بالاحمر", "rot|rote|roten|roter|rotes", "rouge|rouges", "rojo|roja|rojos|rojas"),
    ("colour.is.green", "green", "أخضر|اخضر|خضراء|بالأخضر|بالاخضر", "grün|grüne|grünen|grüner|grünes", "vert|verte|verts|vertes", "verde|verdes"),
    ("colour.is.yellow", "yellow", "أصفر|اصفر|صفراء|بالأصفر|بالاصفر", "gelb|gelbe|gelben|gelber|gelbes", "jaune|jaunes", "amarillo|amarilla|amarillos|amarillas"),
    ("colour.is.orange", "orange", "برتقالي|برتقالية|بالبرتقالي", "orange|orangen", "orange|oranges", "naranja|naranjas|anaranjado|anaranjada"),
    ("colour.is.grey", "grey|gray", "رمادي|رمادية|بالرمادي", "grau|graue|grauen|grauer|graues", "gris|grise|grises", "gris|grises"),
    ("colour.is.white", "white", "أبيض|ابيض|بيضاء|بالأبيض|بالابيض", "weiß|weiss|weiße|weisse|weißen|weissen|weißer|weisser", "blanc|blanche|blancs|blanches", "blanco|blanca|blancos|blancas"),
    ("colour.change", "make|change|turn|paint|colour|color|in|into", "اجعله|اجعلها|اجعل|خليه|خليها|خله|خلها|غير|لون|اللون|لونه|لونها", "mach|mache|machen|andere|andern|farbe|farbe|farben|in", "mets|mettez|met|change|changez|rends|rendez|couleur|en", "pon|ponlo|ponla|ponga|hazlo|hazla|haga|cambia|cambie|color|en|pinta"),
    # The size of the thing in sight: "mach sie größer", "rends-la plus grande", "hazlo más pequeño", "كبرها". A word here changes it alone.
    ("size.bigger", "bigger|larger", "أكبر|كبرها|كبره|كبريها|كبريه", "größer|grösser|vergrößere|vergrößern|vergrössere|vergrössern", "grand|grande|gros|grosse|agrandis|agrandissez|agrandir", "grande|agrandalo|agrandala|agrándalo|agrándala|agrande|agránde|agrándelo|agrándela"),
    # The letters of the screen, whose size is the person's comfort and not the thing's: "larger text", "schrift größer".
    ("size.text", "text|letters|letter|writing|font|words|buttons|everything", "الخط|خط|النص|نص|الكتابه|الكتابة|الحروف", "schrift|text|buchstaben|alles", "texte|lettres|ecriture|écriture|police|tout", "letra|letras|texto|todo"),
    ("size.smaller", "smaller", "أصغر|اصغر|صغرها|صغره|صغريها|صغريه", "kleiner|verkleinere|verkleinern", "petit|petite|rapetisse|rapetissez|réduis|réduisez", "pequeño|pequeña|chico|chica|achícalo|achícala|achíquelo|achíquela"),
    ("colour.new", "a|an|new|another", "جديد|جديدة|آخر", "ein|eine|einen|neue|neuen|neues|neu", "un|une|nouveau|nouvelle|autre", "un|una|nuevo|nueva|otro|otra"),
    ("colour.fill", "it|the|to|please|its|set|be|should|can|you|could|would|of|this|that|text|numbers|letters|background|instead|now|i|want|like|lets|and|me",
     "إلى|الى|من|فضلك|أريد|اريد|ه|ها", "sie|es|ihn|die|der|das|den|auf|bitte|zu|soll|sein|konnen|konnten|ich|mochte|hatte|gern|schrift|jetzt|stattdessen|bitte",
     "le|la|les|l|s'il|vous|plait|te|sa|son|de|du|je|voudrais|veux|plutot|maintenant|a|plus|peu", "el|la|lo|a|de|por|favor|su|quiero|me|gustaria|ahora|mejor|mas|más|poco"),
    # Counting toward a goal that is there: "log 2 glasses of water", "add 3000 steps". The star is the number, its unit, and maybe what.
    ("goal.log", "log *|add *|count *|record *|track *|note down *|note *|put down *|i had another *|i drank another *|another *|plus *", "سجل *|أضف *|اضف *|احسب *|شربت * أخرى|كوب آخر *",
     "trage * ein|notiere *|zähle *|erfasse *|füge * hinzu|noch *|plus *", "note *|ajoute *|compte *|enregistre *|encore *|plus *", "anota *|apunta *|añade *|suma *|registra *|cuenta *|otro *|otros *|más *"),
    ("goal.of", "of", "من", "von|an", "de|d'", "de"),
    ("goal.water.thing", "water", "ماء|الماء|مياه", "wasser", "eau|d'eau", "agua"),
    # "I went running today", "I meditated": a habit that was done. What tells that the person did it, and the small words beside the habit's own.
    ("habit.did", "i|i've|ive|we|we've", "أنا|انا|لقد|قد", "ich|wir|hab|habe|bin|war", "je|j'ai|j|nous|suis|ai", "yo|hoy|fui|hice|sali|ya"),
    ("habit.did.fill", "i|i've|ive|we|we've|have|has|went|did|done|my|our|today|this|morning|afternoon|evening|tonight|already|just|for|a|an|go|going|got|had|some|bit|of|little|to|the|do|finally|again|also|too|and|did|it",
     "أنا|انا|لقد|قد|اليوم|ذهبت|فعلت|إلى|الى|صباحا|مساء|هذا|الصباح|المساء|بعض|قليلا|أيضا|ايضا",
     "ich|wir|hab|habe|haben|bin|sind|war|waren|heute|schon|gerade|mein|meine|meinen|gemacht|gegangen|einen|eine|ein|morgens|abends|morgen|abend|zum|zur|zu|bisschen|gehen|machen|endlich|auch|wieder|und|es",
     "je|j'ai|j|nous|suis|sommes|ai|avons|alle|allee|alles|fait|faire|aller|aujourd'hui|aujourd|hui|deja|mon|ma|mes|du|de|la|le|les|un|une|ce|matin|soir|peu|enfin|aussi|encore|et|l",
     "yo|hoy|fui|fuimos|he|hemos|hice|ido|hecho|ya|mi|mis|a|al|un|una|esta|manana|tarde|noche|ir|hacer|sali|salir|poco|de|el|la|por|fin|tambien|otra|vez|y|lo"),
    # What a day's goal counts: its unit, as Heme or a person wrote it.
    ("goal.unit.water", "glass|glasses|cup|cups", "كوب|أكواب|كأس|كؤوس", "glas|gläser|becher|tasse|tassen", "verre|verres|tasse|tasses", "vaso|vasos|taza|tazas"),
    ("goal.unit.steps", "step|steps", "خطوة|خطوات", "schritt|schritte", "pas", "paso|pasos"),
    # What may stand beside the number, and nothing else.
    ("measure.unit", "kg|kilo|kilos|kilograms|kilogram|lb|lbs|pounds|pound|hour|hours|h|hrs|hr|and|a|half|over|today|this|morning|evening|last|night|now|degrees|degree|mg|dl|mmol|l|bpm|c|f|celsius|fahrenheit|only|about|minutes|min", "كيلو|كغ|كجم|كيلوغرام|ساعة|ساعات|ونصف|و|نصف|على|اليوم|الآن|درجة|فقط",
     "kg|kilo|kilogramm|stunde|stunden|std|und|eine|halbe|halb|zu|auf|heute|grad|mg|dl|mmol|l|jetzt|nur|etwa|minuten|pfund", "kg|kilo|kilos|kilogrammes|heure|heures|h|et|demie|demi|sur|aujourd'hui|degrés|degré|mg|dl|mmol|l|ce|matin|soir|seulement|environ|minutes", "kg|kilo|kilos|kilogramos|hora|horas|h|y|media|sobre|hoy|grados|grado|mg|dl|mmol|l|esta|mañana|noche|solo|unas|minutos|libras|con"),
    ("measure.half", "half", "نصف|ونصف", "halb|halbe|einhalb", "demie|demi", "media|medio"),
    # How long ago: the number stands before it.
    ("time.days.1", "day|days", "يوم|أيام|يوما", "tag|tage|tagen", "jour|jours", "día|días"),
    ("time.days.7", "week|weeks", "أسبوع|أسابيع|أسبوعا", "woche|wochen", "semaine|semaines", "semana|semanas"),
    ("time.days.30", "month|months", "شهر|أشهر|شهرا", "monat|monate|monaten", "mois", "mes|meses"),
    ("time.days.365", "year|years", "سنة|سنوات|سنين", "jahr|jahre|jahren", "an|ans|année|années", "año|años"),
    ("time.ago", "ago|for|since|now|already|about|a|one|the|last", "منذ|قبل|من", "vor|seit|schon|einem|einer|dem", "depuis|il|y|a|déjà|un|une", "hace|desde|ya|un|una"),
    ("time.one", "a|one", "واحد", "einem|einer|ein|eine", "un|une", "un|una"),
    ("time.and", "and|on|every|also", "و|كل|يوم", "und|am|an|jeden", "et|le|les|chaque", "y|e|los|el|cada"),
    # Said when nothing else in Heme understood a sentence (core/aims.blood).
    ("aim.focus", "help me focus|help me concentrate|i can't focus|i can't concentrate|i need to focus|i want to focus|i want to concentrate|focus|focus time|deep work|i keep getting distracted|a pomodoro",
     "ساعدني على التركيز|لا أستطيع التركيز|أريد أن أركز|وقت التركيز", "hilf mir mich zu konzentrieren|ich kann mich nicht konzentrieren|ich will mich konzentrieren|ich muss mich konzentrieren|konzentration|ein pomodoro|pomodoro", "aide-moi à me concentrer|je n'arrive pas à me concentrer|je veux me concentrer|je dois me concentrer|j'ai besoin de me concentrer|concentration|un pomodoro", "ayúdame a concentrarme|no puedo concentrarme|quiero concentrarme|necesito concentrarme|concentración|un pomodoro"),
    ("aim.today", "what should i do today|what do i do today|what is there to do today|what's there to do today|plan my day|help me plan my day|my day|what's next today|what have i got on today|what's my plan today|what is my plan for today",
     "ماذا أفعل اليوم|ماذا علي أن أفعل اليوم|خطط يومي|يومي|ما خطتي اليوم", "was soll ich heute machen|was mache ich heute|was muss ich heute machen|was muss ich heute tun|plane meinen tag|hilf mir meinen tag zu planen|mein tag|was steht heute an", "que dois-je faire aujourd'hui|qu'est-ce que je dois faire aujourd'hui|que faire aujourd'hui|planifie ma journée|aide-moi à planifier ma journée|ma journée", "qué hago hoy|qué debo hacer hoy|qué tengo que hacer hoy|planifica mi día|ayúdame a planificar mi día|mi día"),
    ("aim.week", "plan my week|help me plan my week|my week|what's on this week|what is on this week|what should i do this week", "خطط أسبوعي|أسبوعي|ماذا لدي هذا الأسبوع|ماذا عندي هذا الأسبوع|شو عندي هالأسبوع|شو عندي هذا الأسبوع|ايش عندي هالأسبوع|وش عندي هالأسبوع", "plane meine woche|hilf mir meine woche zu planen|meine woche|was steht diese woche an", "planifie ma semaine|aide-moi à planifier ma semaine|ma semaine", "planifica mi semana|ayúdame a planificar mi semana|mi semana"),
    ("aim.tired", "i am tired all the time|i'm tired all the time|i feel tired all the time|i am always tired|i'm always tired|i feel tired|why am i so tired|i have no energy", "أنا متعب دائما|أشعر بالتعب|أشعر بالتعب دائما|ليس لدي طاقة", "ich bin immer müde|ich bin ständig müde|ich bin müde|ich habe keine energie", "je suis toujours fatigué|je suis toujours fatiguée|je suis fatigué|je suis fatiguée|je n'ai pas d'énergie", "siempre estoy cansado|siempre estoy cansada|estoy cansado|estoy cansada|no tengo energía"),
    ("aim.pack", "pack for *|a list of things to pack for *|make a list of things to pack for *|things to pack for *|what to pack for *|packing for *|help me pack for *|help me pack for a trip to *|pack for a trip to *|pack for my trip to *|what should i pack for *|what do i need to pack for *|packing list for *|a packing list for *", "أغراض السفر إلى *|ماذا أحزم ل*|قائمة أغراض السفر إلى *", "packen für *|koffer packen für *|packliste für *|eine packliste für *|was muss ich für * einpacken|was brauche ich für *", "faire ma valise pour *|valise pour *|liste de valise pour *|que mettre dans ma valise pour *", "hacer la maleta para *|maleta para *|lista de equipaje para *|qué llevo a *"),
    ("aim.water", "drink more water|drink more|drink enough water", "أشرب ماء أكثر|أشرب المزيد من الماء|شرب المزيد من الماء|أشرب ماء كافيا", "mehr wasser trinken|mehr trinken|genug trinken|genug wasser trinken|wasser trinken", "boire plus d'eau|boire plus|boire assez d'eau|boire de l'eau|boire davantage", "beber más agua|beber más|beber agua|beber suficiente agua|tomar más agua"),
    ("aim.walk", "walk more|walk more often|more steps", "أمشي أكثر|المشي أكثر", "mehr gehen|mehr laufen|mehr zu fuß gehen|mehr spazieren gehen|mehr schritte", "marcher plus|marcher davantage|plus de pas", "caminar más|andar más|más pasos"),
    ("aim.calm", "i am stressed|i'm stressed|i feel stressed|i can't sleep|i am nervous|i'm nervous|calm me down|i can't calm down|i am anxious|i'm anxious|i feel anxious", "أنا متوتر|أنا متوترة|لا أستطيع النوم|أشعر بالتوتر|أنا قلق|أنا قلقة", "ich bin gestresst|ich habe stress|ich kann nicht schlafen|ich kann nicht einschlafen|ich bin nervös|ich bin aufgeregt|hilf mir zu entspannen|ich will mich entspannen|ich möchte mich entspannen|beruhige mich", "je suis stressé|je suis stressée|je n'arrive pas à dormir|je n'arrive pas à m'endormir|je suis nerveux|je suis nerveuse|je suis anxieux|je suis anxieuse|aide-moi à me détendre|je veux me détendre|je voudrais me détendre", "estoy estresado|estoy estresada|no puedo dormir|estoy nervioso|estoy nerviosa|tengo ansiedad|ayúdame a relajarme|quiero relajarme"),
    ("aim.bored", "im bored|i am bored|i'm bored|i feel bored|so bored|i am so bored|i'm so bored", "أنا ملول|أشعر بالملل|أريد أن ألعب", "mir ist langweilig|ich langweile mich|ich will spielen|ich möchte spielen|etwas zum spielen", "je m'ennuie|je veux jouer|je voudrais jouer|quelque chose pour jouer", "estoy aburrido|estoy aburrida|me aburro|quiero jugar|algo para jugar"),
    ("aim.be", "be more *|become more *|be a better *|become a better *|be less *", "أكون أكثر *|أصبح أكثر *", "ein besserer * sein|ein besserer * werden|eine bessere * sein|eine bessere * werden|weniger * sein", "être plus *|devenir plus *|être moins *|être un meilleur *|être une meilleure *", "ser más *|ser menos *|ser un mejor *|ser una mejor *|ser mejor *"),
    ("aim.birthday", "birthday of * on *|the birthday of * is *|the birthday of * is on *|the birthday of * on *", "عيد ميلاد * في *|عيد ميلاد * يوم *", "geburtstag von * am *|geburtstag von * ist am *|* hat am * geburtstag|* geburtstag am *|* geburtstag ist am *", "anniversaire de * le *|l'anniversaire de * est le *|anniversaire d'* le *", "cumpleaños de * el *|el cumpleaños de * es el *|cumpleaños de * es el *"),
    ("aim.chore", "water my plants|water the plants|clean the house|clean my room|clean the kitchen|clean the bathroom|do the laundry|vacuum|do the cleaning|tidy up|tidy my room|housework|change the sheets|take out the trash|take out the bins", "تنظيف البيت|أنظف البيت|سقي النباتات|أسقي النباتات|غسل الملابس|ترتيب الغرفة", "wohnung putzen|haus putzen|putzen|bad putzen|küche putzen|staubsaugen|pflanzen gießen|blumen gießen|wäsche waschen|aufräumen|zimmer aufräumen|bett beziehen|müll rausbringen", "faire le ménage|ménage|arroser les plantes|faire la lessive|passer l'aspirateur|ranger ma chambre|nettoyer la cuisine|nettoyer la salle de bain|sortir les poubelles", "limpiar la casa|limpiar la cocina|limpiar el baño|regar las plantas|lavar la ropa|poner la lavadora|pasar la aspiradora|ordenar mi habitación|sacar la basura"),
    ("aim.break", "i need a break|take a break|a break|a short break|a coffee break", "أحتاج إلى استراحة|استراحة", "ich brauche eine pause|eine pause|pause machen|kurze pause", "j'ai besoin d'une pause|une pause|faire une pause", "necesito un descanso|un descanso|hacer una pausa|una pausa"),
    ("aim.more", "pray more|write more|cook more|cook more at home|draw more|sing more|meditate more|stretch more|practise more|practice more|play outside more|laugh more|smile more", "أصلي أكثر|أكتب أكثر", "mehr beten|mehr schreiben|mehr kochen|mehr malen|mehr singen|mehr meditieren|mehr üben|mehr lachen", "prier plus|écrire plus|cuisiner plus|dessiner plus|chanter plus|méditer plus|rire plus", "rezar más|escribir más|cocinar más|dibujar más|cantar más|meditar más|practicar más|reír más"),
    ("aim.read", "read more|read more books|read books", "أقرأ أكثر|القراءة أكثر|أقرأ الكتب", "mehr lesen|mehr bücher lesen|bücher lesen", "lire plus|lire davantage|lire plus de livres|lire des livres", "leer más|leer más libros|leer libros"),
    ("aim.eat", "eat healthier|eat healthy|eat healthily|eat better|healthier food|eat more vegetables|eat more fruit|eat more fruit and vegetables|eat more healthily", "آكل صحيا|آكل بشكل صحي|الأكل الصحي|آكل خضارا أكثر", "gesünder essen|gesund essen|mich gesünder ernähren|mich gesund ernähren|besser essen|mehr gemüse essen|mehr obst essen|mehr obst und gemüse essen", "manger mieux|manger plus sainement|manger sainement|manger plus de légumes|manger plus de fruits|manger plus de fruits et légumes", "comer mejor|comer más sano|comer sano|comer más verduras|comer más fruta|comer más frutas y verduras"),
    ("aim.often", "* more often", "* أكثر", "öfter *|* öfter *", "* plus souvent", "* más a menudo"),
    ("aim.time", "spend more time with *|more time with *|have more time for *|more time for *|spend more time on *", "وقت أكثر مع *|قضاء وقت أكثر مع *", "mehr zeit mit * verbringen|mehr zeit mit *|mehr zeit für *", "passer plus de temps avec *|plus de temps avec *|plus de temps pour *", "pasar más tiempo con *|más tiempo con *|más tiempo para *"),
    ("aim.learn", "learn *|learn how to *|learn to *|practise *|practice *|get better at *", "تعلم *|أتعلم *|أريد أن أتعلم *", "* lernen|* üben|besser werden in *", "apprendre *|apprendre à *|apprendre le *|apprendre l'*|apprendre la *|m'améliorer en *", "aprender *|aprender a *|practicar *|mejorar en *"),
    ("aim.save", "save for *|save up for *|save money for *|put money aside for *", "أدخر ل*|أريد أن أدخر ل*|توفير المال ل*", "sparen für *|für * sparen|geld sparen für *", "économiser pour *|mettre de l'argent de côté pour *|épargner pour *", "ahorrar para *|ahorrar dinero para *"),
]
ROWS += HABITS


# Messages between people who both have Heme (core/letters*.blood). Kept in one block, like the things above.
LETTERS = [
    # Who, then what to write. A way with one star names only who: the conversation opens, or is begun.
    ("letter.to", "write to * saying *|write to * that *|write to * *|write to *|send a message to * saying *|send a message to * *|send a message to *|send * a message saying *|send * a message *|send * a message|message * saying *|message * *|message *|send * a text *|chat with *|my conversation with *|the conversation with *|open the conversation with *|open my conversation with *|my messages with *|messages from *|open my messages with *|open messages from *|write back to *",
     "اكتب ل* *|اكتب إلى * *|اكتب ل*|اكتب إلى *|أرسل رسالة إلى * *|أرسل رسالة ل* *|أرسل رسالة إلى *|أرسل رسالة ل*|ارسل رسالة الى * *|ارسل رسالة الى *|أرسل ل* *|ارسل ل* *|ابعث ل* *|راسل *|محادثتي مع *|المحادثة مع *|رسائل من *|افتح المحادثة مع *",
     "schreib * *|schreibe * *|schreib an * *|schreibe an * *|schreib *|schreibe *|schreib an *|schreibe an *|schick * eine nachricht *|schicke * eine nachricht *|schick * eine nachricht|schicke * eine nachricht|nachricht an * *|nachricht an *|schreib * eine nachricht *|meine nachrichten mit *|nachrichten von *|die unterhaltung mit *|öffne die unterhaltung mit *|chat mit *",
     "écris à * que *|écris à * *|écris à *|écrire à * *|écrire à *|envoie un message à * *|envoie un message à *|envoie à * *|message à * *|message à *|mes messages avec *|les messages de *|la conversation avec *|ouvre la conversation avec *",
     "escribe a * que *|escribe a * *|escribe a *|escríbele a * *|escríbele a *|envía un mensaje a * *|envía un mensaje a *|manda un mensaje a * *|manda un mensaje a *|envía a * *|manda a * *|mándale a * *|mensaje a * *|mensaje a *|mis mensajes con *|los mensajes de *|la conversación con *|abre la conversación con *"),
    # Words only said to a person: with somebody unknown they begin a conversation.
    ("letter.tell", "tell * that *|tell * *|let * know that *|let * know *|say to * that *|say to * *",
     "قل ل* أن *|قل ل* *|قولي ل* *|بلغ * أن *|بلغ * *|خبر * أن *|أخبر * أن *|أخبر * *",
     "sag * dass *|sage * dass *|sag * *|sage * *|sag * bescheid dass *|sage * bescheid dass *|richte * aus dass *|richte * aus *",
     "dis à * que *|dis à * *|dites à * que *|dites à * *|préviens * que *|préviens * *",
     "dile a * que *|dile a * *|di a * que *|di a * *|dígale a * que *|avisa a * que *|avisa a * *"),
    # The answer to "with Heme or with the telephone's own messages".
    ("letter.heme", "write to * with heme *|write to * with heme|message * with heme *|message * with heme",
     "اكتب ل* عبر هيمي *|اكتب ل* عبر هيمي", "schreib * mit heme *|schreib * mit heme", "écris à * avec heme *|écris à * avec heme", "escribe a * con heme *|escribe a * con heme"),
    # An answer, to whoever wrote last or to the conversation that is open.
    ("letter.answer", "answer her *|answer him *|answer them *|reply to her *|reply to him *|reply to them *|tell her *|tell him *|tell them *|write back *|reply *|answer *",
     "رد عليها *|رد عليه *|رد عليهم *|أجبها *|أجبه *|قل لها *|قل له *|رد *|أجب *",
     "antworte ihr *|antworte ihm *|antworte ihnen *|sag ihr *|sag ihm *|sage ihr *|sage ihm *|schreib zurück *|antworte *",
     "réponds-lui *|réponds lui *|réponds-leur *|dis-lui *|dis lui *|réponds *",
     "contéstale *|respóndele *|contéstales *|dile *|contesta *|responde *"),
    ("letter.read", "read me my messages|read my messages|read my new messages|read the messages|read me the messages|read them|my messages|messages|new messages|any messages|any new messages|do i have messages|do i have any messages|do i have new messages|do i have a message|did anyone write|did anybody write|did somebody write|has anyone written|has anybody written|what did they write|show my messages|show me my messages|who wrote",
     "اقرأ رسائلي|اقرأ لي رسائلي|اقرأ الرسائل|رسائلي|الرسائل|رسائل جديدة|هل لدي رسائل|هل عندي رسائل|هل وصلتني رسائل|هل كتب أحد|من كتب",
     "lies meine nachrichten|lies mir meine nachrichten vor|lies mir die nachrichten vor|lies die nachrichten|meine nachrichten|nachrichten|neue nachrichten|habe ich nachrichten|habe ich neue nachrichten|hab ich nachrichten|hat jemand geschrieben|wer hat geschrieben",
     "lis mes messages|lis-moi mes messages|lis moi mes messages|lis les messages|mes messages|nouveaux messages|ai-je des messages|j'ai des messages|est-ce que j'ai des messages|quelqu'un a écrit|qui a écrit",
     "lee mis mensajes|léeme mis mensajes|lee los mensajes|mis mensajes|mensajes nuevos|tengo mensajes|tengo mensajes nuevos|alguien escribió|alguien me escribió|quién escribió"),
    ("letter.block", "block *|block * from writing to me|i don't want messages from *|stop messages from *", "احظر *|حظر *|لا أريد رسائل من *", "blockiere *|blockier *|sperre *|ich will keine nachrichten von *",
     "bloque *|bloquer *|je ne veux plus de messages de *", "bloquea *|bloquear *|no quiero mensajes de *"),
    ("letter.unblock", "unblock *|stop blocking *|let * write to me again", "ألغ حظر *|الغ حظر *|إلغاء حظر *", "entsperre *|blockierung von * aufheben|gib * wieder frei", "débloque *|débloquer *", "desbloquea *|desbloquear *"),
    ("letter.leave", "leave the conversation with *|leave my conversation with *|leave the chat with *|leave the * conversation|leave the * chat|leave the * group|stop writing with *|end the conversation with *|leave *",
     "غادر المحادثة مع *|اترك المحادثة مع *|غادر محادثة *|اترك محادثة *|أنه المحادثة مع *", "verlasse die unterhaltung mit *|verlass die unterhaltung mit *|verlasse den chat *|verlass den chat *|beende die unterhaltung mit *|verlasse *",
     "quitte la conversation avec *|quitter la conversation avec *|quitte le groupe *|quitte la conversation *|quitte *", "sal de la conversación con *|deja la conversación con *|sal del grupo *|sal de la conversación *|sal de *"),
    ("letter.delete", "delete the conversation with *|delete my conversation with *|delete the chat with *|delete my chat with *|delete my messages with *|delete the messages with *|delete the messages from *|delete all messages from *|delete the * conversation|delete the * chat",
     "احذف المحادثة مع *|احذف محادثتي مع *|احذف رسائلي مع *|احذف الرسائل من *|احذف محادثة *", "lösche die unterhaltung mit *|lösch die unterhaltung mit *|lösche meine nachrichten mit *|lösche die nachrichten von *|lösche den chat mit *",
     "supprime la conversation avec *|supprimer la conversation avec *|supprime mes messages avec *|supprime les messages de *", "borra la conversación con *|borrar la conversación con *|borra mis mensajes con *|borra los mensajes de *|elimina la conversación con *"),
    # A thing, then who: "send my shopping list to Sara". And who, then a thing: "send Sara my shopping list".
    ("letter.give", "send * to *|share * in the conversation with *", "أرسل * إلى *|أرسل * ل*|ارسل * الى *|ابعث * ل*", "schick * an *|schicke * an *|sende * an *", "envoie * à *|envoyer * à *", "envía * a *|manda * a *|mándale * a *"),
    ("letter.give.to", "send * my *|send * the *|give * my *", "أرسل ل* *|ابعث ل* *", "schick * meine *|schicke * meine *|schick * meinen *|schick * mein *|schick * die *|schicke * die *|schick * den *|schicke * den *",
     "envoie à * ma *|envoie à * mon *|envoie à * mes *|envoie à * la *|envoie à * le *", "envía a * mi *|envía a * mis *|manda a * mi *|manda a * mis *|envía a * la *|manda a * la *"),
    # A conversation of several people.
    ("letter.group", "start a family conversation|start a family chat|make a family conversation|make a family chat|a family conversation|a family chat|a family group|family chat|family conversation|a conversation for the family|a chat for the family|a group conversation called *|a group chat called *|a conversation called *|start a group called *|a group called *|a group conversation for *|a group chat for *",
     "محادثة للعائلة|محادثة العائلة|ابدأ محادثة للعائلة|مجموعة العائلة|محادثة جماعية باسم *|مجموعة باسم *", "eine familienunterhaltung|ein familienchat|familienchat|familiengruppe|starte einen familienchat|eine gruppe namens *|ein gruppenchat namens *|eine unterhaltung namens *",
     "une conversation de famille|un groupe famille|groupe famille|discussion de famille|crée une conversation de famille|un groupe appelé *|une conversation appelée *",
     "una conversación familiar|un chat familiar|un grupo familiar|grupo familiar|chat familiar|crea un chat familiar|un grupo llamado *|una conversación llamada *"),
    # Whether this phone waits for messages while Heme is closed (core/letters_awake.blood). Heard with "Heme" in it.
    ("letter.awake.on", "always wait for messages|wait for messages all the time|keep messages coming when heme is closed|let messages ring when heme is closed|ring for messages when heme is closed|tell me about new messages when heme is closed",
     "انتظر الرسائل دائما|انتظر الرسائل دائماً|نبهني بالرسائل حين يكون هيمي مغلقا|نبهني بالرسائل وهيمي مغلق", "warte immer auf nachrichten|nachrichten auch wenn heme zu ist|sag mir neue nachrichten wenn heme zu ist",
     "attends toujours les messages|préviens-moi des messages quand heme est fermé|les messages même quand heme est fermé", "espera siempre los mensajes|avísame de los mensajes con heme cerrado|los mensajes también con heme cerrado"),
    ("letter.awake.charging", "wait for messages only while charging|wait for messages only on the charger|messages only while charging",
     "انتظر الرسائل أثناء الشحن فقط|الرسائل أثناء الشحن فقط", "warte nur beim laden auf nachrichten|nachrichten nur beim laden",
     "attends les messages seulement en charge|les messages seulement pendant la charge", "espera los mensajes solo cargando|los mensajes solo mientras carga"),
    ("letter.awake.off", "don't wait for messages when heme is closed|do not wait for messages when heme is closed|stop waiting for messages|never wait for messages",
     "لا تنتظر الرسائل حين يكون هيمي مغلقا|توقف عن انتظار الرسائل", "warte nicht auf nachrichten wenn heme zu ist|hör auf auf nachrichten zu warten",
     "n'attends pas les messages quand heme est fermé|arrête d'attendre les messages", "no esperes los mensajes con heme cerrado|deja de esperar los mensajes"),
    ("letter.awake.how", "how do messages reach me when heme is closed|do messages ring when heme is closed|will i get messages when heme is closed|do i get messages when heme is closed",
     "هل تصلني الرسائل وهيمي مغلق|هل ترن الرسائل وهيمي مغلق", "kommen nachrichten wenn heme zu ist|klingeln nachrichten wenn heme zu ist",
     "est-ce que les messages arrivent quand heme est fermé|les messages sonnent-ils quand heme est fermé", "me llegan los mensajes con heme cerrado|suenan los mensajes con heme cerrado"),
]
ROWS += LETTERS


# Letting somebody see what was ticked (core/care*.blood). Stars: who, then what.
CARE = [
    ("care.offer", "* may see that i took my *|* may see that i take my *|* may see that i ticked my *|* may see when i take my *|* may see when i tick my *|* may see whether i took my *|* may see my *|* can see that i took my *|* can see my *|let * see that i took my *|let * see when i take my *|let * see whether i took my *|let * see my *|show * that i took my *",
     "يمكن ل* أن ترى أنني أخذت *|يمكن ل* أن يرى أنني أخذت *|يمكن ل* أن ترى *|يمكن ل* أن يرى *|دع * ترى أنني أخذت *|دع * يرى أنني أخذت *|دع * ترى *|دع * يرى *|اسمح ل* أن ترى *|اسمح ل* أن يرى *|اسمح ل* برؤية *",
     "* darf sehen dass ich meine * genommen habe|* darf sehen ob ich meine * genommen habe|* darf sehen wann ich meine * nehme|* darf meine * sehen|lass * sehen dass ich meine * genommen habe|lass * sehen ob ich meine * genommen habe|lass * meine * sehen",
     "* peut voir que j'ai pris mes *|* peut voir si j'ai pris mes *|* peut voir quand je prends mes *|* peut voir mes *|laisse * voir que j'ai pris mes *|laisse * voir si j'ai pris mes *|laisse * voir mes *",
     "* puede ver que tomé mis *|* puede ver si tomé mis *|* puede ver cuándo tomo mis *|* puede ver mis *|deja que * vea que tomé mis *|deja que * vea si tomé mis *|deja que * vea mis *|deja a * ver mis *"),
    ("care.offer.up", "* may see that i am up|* may see that im up|* may see that i used heme today|* may see that i am all right|* may see that im all right|let * see that i am up|let * see that im up|let * know that i am up|let * know that im up|let * see that i used heme today",
     "يمكن ل* أن ترى أنني استيقظت|يمكن ل* أن يرى أنني استيقظت|يمكن ل* أن ترى أنني بخير|يمكن ل* أن يرى أنني بخير|دع * ترى أنني استيقظت|دع * يرى أنني استيقظت",
     "* darf sehen dass ich auf bin|* darf sehen dass ich heme benutzt habe|lass * sehen dass ich auf bin|lass * wissen dass ich auf bin",
     "* peut voir que je suis levé|* peut voir que je suis levée|* peut voir que j'ai utilisé heme|laisse * voir que je suis levé|laisse * voir que je suis levée",
     "* puede ver que estoy levantado|* puede ver que estoy levantada|* puede ver que usé heme hoy|deja que * vea que estoy levantado|deja que * vea que estoy levantada"),
    ("care.ask", "ask * whether i may see her *|ask * whether i may see his *|ask * whether i may see their *|ask * if i may see her *|ask * if i may see his *|ask * if i may see their *|ask * if i can see her *|ask * if i can see his *|ask * to let me see her *|ask * to let me see his *|ask * whether i can see her *|ask * whether i can see his *",
     "اسأل * إن كان يمكنني أن أرى *|اسأل * هل يمكنني أن أرى *|اسأل * أن تسمح لي برؤية *|اسأل * أن يسمح لي برؤية *|اسأل * إن كنت أستطيع رؤية *",
     "frag * ob ich ihre * sehen darf|frag * ob ich seine * sehen darf|frage * ob ich ihre * sehen darf|frage * ob ich seine * sehen darf|frag * ob ich ihre * sehen kann|frag * ob ich seine * sehen kann",
     "demande à * si je peux voir ses *|demande à * si je peux voir son *|demande à * si je peux voir sa *|demande à * de me laisser voir ses *",
     "pregunta a * si puedo ver sus *|pregunta a * si puedo ver su *|pregúntale a * si puedo ver sus *|pregúntale a * si puedo ver su *|pide a * que me deje ver sus *"),
    ("care.nudge", "tell * if i haven't ticked my *|tell * if i havent ticked my *|tell * if i haven't taken my *|tell * if i havent taken my *|tell * if i forget my *|let * know if i forget my *|* may get a notice if i forget my *|* may get a notice if i haven't ticked my *",
     "أخبر * إن لم أعلّم *|أخبر * إن نسيت *|نبه * إن نسيت *|نبه * إن لم آخذ *",
     "sag * bescheid wenn ich meine * vergesse|sag * bescheid wenn ich meine * nicht abgehakt habe|* darf einen hinweis bekommen wenn ich meine * vergesse",
     "préviens * si j'oublie mes *|préviens * si je n'ai pas coché mes *|* peut recevoir un avis si j'oublie mes *",
     "avisa a * si olvido mis *|avisa a * si no marqué mis *|* puede recibir un aviso si olvido mis *"),
    ("care.nudge.one", "tell * if i haven't ticked|tell * if i havent ticked|tell * if i forget|let * know if i forget|tell * if i don't use heme|tell * if i dont use heme|tell * if nothing was touched",
     "أخبر * إن لم أعلّم|أخبر * إن نسيت|نبه * إن نسيت|أخبر * إن لم أستخدم هيمي",
     "sag * bescheid wenn ich es vergesse|sag * bescheid wenn ich heme nicht benutze", "préviens * si j'oublie|préviens * si je n'utilise pas heme", "avisa a * si lo olvido|avisa a * si no uso heme"),
    ("care.nudge.off", "* gets no notices|* gets no notice|no notices for *|stop the notices for *|don't tell * when i forget|dont tell * when i forget",
     "لا تنبه *|أوقف التنبيهات ل*|لا تخبر * إن نسيت", "keine hinweise für *|keine hinweise mehr für *|sag * nicht bescheid", "plus d'avis pour *|pas d'avis pour *|ne préviens pas *", "sin avisos para *|no avises a *|ya no avises a *"),
    ("care.stop", "stop * seeing my *|stop letting * see my *|* may no longer see my *|* may not see my * any more|* may not see my * anymore|* can no longer see my *",
     "أوقف رؤية * ل*|لا تدع * ترى *|لا تدع * يرى *|لم يعد يمكن ل* أن ترى *|لم يعد يمكن ل* أن يرى *",
     "* soll meine * nicht mehr sehen|* darf meine * nicht mehr sehen|lass * meine * nicht mehr sehen",
     "* ne voit plus mes *|* ne peut plus voir mes *|ne laisse plus * voir mes *",
     "que * deje de ver mis *|* ya no puede ver mis *|no dejes que * vea mis *"),
    ("care.stop.who", "stop * seeing|stop * watching|stop letting * see|* may no longer see|* may not see anything any more",
     "أوقف رؤية *|لا تدع * ترى|لا تدع * يرى", "* soll nichts mehr sehen|* darf nichts mehr sehen", "* ne voit plus rien|* ne peut plus rien voir", "que * deje de ver|* ya no puede ver nada"),
    ("care.stop.all", "nobody may see my *|nobody may see what i tick|stop sharing my ticks|stop showing my ticks|stop all watching|nobody may watch me",
     "لا أحد يرى *|لا أحد يرى ما أعلّمه|أوقف مشاركة علاماتي", "niemand darf meine * sehen|niemand darf sehen was ich abhake|hör auf meine haken zu teilen", "personne ne voit mes *|personne ne voit ce que je coche|arrête de partager mes coches", "nadie puede ver mis *|nadie puede ver lo que marco|deja de compartir mis marcas"),
    ("care.who", "who sees my *|who can see my *|who sees what i tick|who sees my ticks|who sees what|who can see what i tick|who watches me|who is watching me",
     "من يرى *|من يرى ما أعلّمه|من يرى ماذا|من يراقبني", "wer sieht meine *|wer sieht was ich abhake|wer sieht was|wer beobachtet mich", "qui voit mes *|qui voit ce que je coche|qui voit quoi|qui me surveille", "quién ve mis *|quién ve lo que marco|quién ve qué|quién me vigila"),
    ("care.fine", "i'm fine|im fine|i am fine|i'm ok|im ok|i am ok|i'm okay|i am okay|i'm all right|i am all right|i'm alright|all is well",
     "أنا بخير|انا بخير|أنا تمام|كل شيء بخير", "mir geht es gut|mir gehts gut|mir geht's gut|alles in ordnung|alles gut bei mir", "je vais bien|tout va bien|je suis bien", "estoy bien|todo bien|estoy bien gracias"),
    # What "who sees my *" and "* may see my *" are about.
    ("care.what.medicine", "tablets|tablet|pills|pill|medicine|medicines|meds|medication|drops", "حبوبي|حبوب|الحبوب|دوائي|دواء|الدواء|أدويتي", "tabletten|tablette|pillen|medikamente|medizin|tropfen", "comprimés|comprimé|pilules|médicaments|cachets|gouttes", "pastillas|pastilla|medicinas|medicamentos|gotas"),
    ("care.what.ticks", "ticks|tick|routine|habits", "علاماتي|علامات|روتيني", "haken|routine", "coches|routine", "marcas|rutina"),
]
ROWS += CARE

# The day (core/day.blood, core/day_anchor.blood, core/day_week.blood, docs/DAY.md): where one was, what a habit hangs on,
# and the look back on a week.
DAY = [
    ("day.where", "where was i|where was i again|what was i doing|what was i doing again|what was i in the middle of|what was i working on|i lost my thread|i've lost my thread|i lost the thread|i lost track|i've lost track|i got distracted|i was distracted|i got interrupted|i was interrupted|i forgot what i was doing|where did i leave off|where did i stop|remind me what i was doing|what am i in the middle of",
     "أين كنت|أين وصلت|أين توقفت|ماذا كنت أفعل|ماذا كنت أعمل|نسيت ماذا كنت أفعل|ضاع مني الخيط|فقدت الخيط|تشتت انتباهي|تشتت|انقطعت|قاطعوني|ذكرني ماذا كنت أفعل",
     "wo war ich|wo war ich stehen geblieben|wo bin ich stehen geblieben|was habe ich gerade gemacht|was hab ich gerade gemacht|was wollte ich gerade machen|was wollte ich gerade tun|woran habe ich gearbeitet|ich habe den faden verloren|ich hab den faden verloren|ich bin abgelenkt worden|ich wurde abgelenkt|ich wurde unterbrochen|ich weiß nicht mehr was ich gemacht habe",
     "où en étais-je|où j'en étais|j'en étais où|qu'est-ce que je faisais|que faisais-je|je faisais quoi|j'ai perdu le fil|j'ai été distrait|j'ai été distraite|on m'a interrompu|on m'a interrompue|où je me suis arrêté|où je me suis arrêtée|je ne sais plus ce que je faisais",
     "dónde estaba|dónde me quedé|en qué estaba|qué estaba haciendo|perdí el hilo|he perdido el hilo|me distraje|me he distraído|me interrumpieron|no sé qué estaba haciendo|recuérdame qué estaba haciendo"),
    ("day.keep", "i'm in the middle of *|i am in the middle of *|im in the middle of *|remember i'm doing *|remember i am doing *|remember that i'm doing *|remember that i am doing *|remember i'm in the middle of *|remember that i'm in the middle of *|remember i'm working on *|remember that i'm working on *|i'm halfway through *|i am halfway through *|keep my place in *|hold my place in *|keep my thread *",
     "أنا في منتصف *|انا في منتصف *|أنا في وسط *|تذكر أنني أعمل على *|تذكر أني أعمل على *|تذكر أنني في منتصف *|تذكر أنني أقوم ب*|احفظ مكاني في *",
     "ich bin mitten in *|ich bin mitten im *|ich bin mitten bei *|merk dir dass ich * mache|merk dir ich mache *|merke dir dass ich * mache|merk dir dass ich an * arbeite|merk dir dass ich mitten in * bin|ich bin halb durch mit *|merk dir wo ich bei * bin",
     "je suis au milieu de *|je suis au milieu des *|je suis au milieu du *|je suis en plein dans *|je suis en plein *|souviens-toi que je fais *|rappelle-toi que je fais *|retiens que je fais *|retiens que je suis sur *|souviens-toi que je suis sur *|garde ma place dans *",
     "estoy en medio de *|estoy en medio del *|estoy a mitad de *|estoy a mitad del *|recuerda que estoy haciendo *|acuérdate de que estoy haciendo *|recuerda que estoy con *|recuerda que estoy en medio de *|guarda mi lugar en *"),
    ("day.done", "i'm done with *|i am done with *|im done with *|i'm finished with *|i am finished with *|i finished *|i've finished *|i have finished *|* is done|* are done|* is finished|* are finished|done with *|finished with *|i'm through with *|i'm not doing * any more|forget *",
     "انتهيت من *|خلصت من *|خلصت *|أنهيت *|انتهى *|انتهت *|لم أعد أعمل على *|انس *",
     "ich bin fertig mit *|ich bin mit * fertig|* ist fertig|* sind fertig|* ist erledigt|* sind erledigt|ich habe * fertig|ich habe * erledigt|fertig mit *|vergiss *",
     "j'ai fini *|j'ai terminé *|j'en ai fini avec *|j'ai fini avec *|* est fini|* est finie|* est terminé|* est terminée|* sont finis|* sont terminés|fini avec *|oublie *",
     "terminé *|ya terminé *|he terminado *|acabé *|ya acabé *|terminé con *|acabé con *|* está hecho|* están hechos|* está terminado|* está terminada|* están terminados|olvida *"),
    ("day.go", "go on with *|go on *|continue *|continue with *|carry on with *|back to *|take me back to *|resume *|let's go on with *|let me go on with *",
     "أكمل *|تابع *|واصل *|ارجع إلى *|ارجع الى *|عد إلى *|عد الى *|أكمل في *",
     "weiter mit *|mach weiter mit *|weitermachen mit *|zurück zu *|zurück zum *|zurück zur *|* fortsetzen|setze * fort",
     "continuer *|continue *|continuer avec *|continue avec *|reprendre *|reprends *|retour à *|retourner à *|on reprend *",
     "seguir con *|sigue con *|continuar con *|continúa con *|continuar *|volver a *|vuelve a *|retomar *|retoma *"),
    ("day.move", "move it|yes move it|ok move it|please move it|move it there|yes, move it", "انقله|نعم انقله|حسنا انقله", "verschieb es|ja verschieb es|verschiebe es|ok verschieb es", "déplace-le|oui déplace-le|déplace-la|oui déplace-la", "muévelo|sí muévelo|muévela|sí muévela"),
    ("day.week", "how was my week|how was the week|how was this week|how did my week go|how did the week go|look back on my week|look back at my week|look back on the week|look back|the week in review|weekly review|my week in review|what did i do this week|what went well this week",
     "كيف كان أسبوعي|كيف كان الأسبوع|كيف مر أسبوعي|راجع أسبوعي|نظرة على أسبوعي|مراجعة الأسبوع|ماذا فعلت هذا الأسبوع|ما الذي سار جيدا هذا الأسبوع",
     "wie war meine woche|wie war die woche|wie lief meine woche|wie lief die woche|rückblick auf meine woche|rückblick auf die woche|wochenrückblick|rückblick|was habe ich diese woche gemacht|was lief gut diese woche",
     "comment s'est passée ma semaine|comment était ma semaine|comment a été ma semaine|comment s'est passée la semaine|bilan de la semaine|bilan de ma semaine|retour sur ma semaine|ma semaine en bref|qu'ai-je fait cette semaine|qu'est-ce qui a bien marché cette semaine",
     "cómo fue mi semana|cómo ha ido mi semana|cómo fue la semana|qué tal mi semana|qué tal la semana|resumen de la semana|repaso de mi semana|repaso de la semana|qué hice esta semana|qué salió bien esta semana"),
    ("day.week.on", "look back every *|look back on *|show me my week every *|show me my week on *|my week every *|look back on my week every *|how was my week every *|weekly review on *|the look back on *",
     "راجع أسبوعي كل *|راجع أسبوعي يوم *|مراجعة الأسبوع كل *|مراجعة الأسبوع يوم *|نظرة على أسبوعي كل *",
     "rückblick jeden *|rückblick am *|wochenrückblick am *|wochenrückblick jeden *|zeig mir meine woche jeden *|zeig mir meine woche am *|rückblick *",
     "bilan chaque *|bilan le *|bilan tous les *|retour sur ma semaine chaque *|retour sur ma semaine le *|montre-moi ma semaine chaque *|montre-moi ma semaine le *",
     "repaso cada *|repaso los *|repaso el *|resumen cada *|resumen los *|muéstrame mi semana cada *|muéstrame mi semana los *"),
    ("day.week.off", "stop the look back|no more look back|no look back|don't show me my week|stop looking back|no weekly review|stop the weekly review|no more weekly review",
     "أوقف مراجعة الأسبوع|لا تعرض أسبوعي|بدون مراجعة الأسبوع|لا مزيد من مراجعة الأسبوع",
     "kein wochenrückblick mehr|keinen rückblick mehr|rückblick aus|wochenrückblick aus|kein rückblick",
     "plus de bilan|arrête le bilan|pas de bilan|plus de bilan de la semaine",
     "no más repaso|quita el repaso|sin repaso|no más resumen de la semana"),
    # What a habit can hang on besides "breakfast" and the prayers of "routine.anchor": the sun, places and kinds of appointment.
    ("day.anchor", "sunrise|sunset|the sunrise|the sunset|sun rise|sun set|dawn|dusk|it gets dark|it gets light|the gym|gym|football|football practice|swimming|training|practice|class|my class|church|the mosque|mosque|my shift|the meeting|the dentist|kindergarten|nursery|university|college|uni",
     "الشروق|شروق الشمس|الغروب|غروب الشمس|المدرسة|الدوام|العمل|النادي|الجامعة|المسجد|الحضانة|التمرين",
     "sonnenaufgang|sonnenuntergang|der schule|schule|der arbeit|arbeit|dem training|training|dem sport|sport|der uni|uni|der kita|kita|der kirche|kirche|der moschee|moschee",
     "lever du soleil|coucher du soleil|le coucher du soleil|le lever du soleil|l'école|école|le travail|travail|la gym|le sport|sport|l'entraînement|entraînement|la fac|fac|la crèche|crèche|la mosquée|mosquée|l'église|église",
     "amanecer|atardecer|el amanecer|el atardecer|la puesta del sol|la salida del sol|la escuela|escuela|el colegio|colegio|el trabajo|trabajo|el gimnasio|gimnasio|el entrenamiento|entrenamiento|la universidad|universidad|la guardería|guardería|la mezquita|mezquita|la iglesia|iglesia"),
    ("day.wd.0", "sunday|sundays", "الأحد|يوم الأحد|احد", "sonntag|sonntags", "dimanche|dimanches", "domingo|domingos"),
    ("day.wd.1", "monday|mondays", "الاثنين|يوم الاثنين|الإثنين|اثنين", "montag|montags", "lundi|lundis", "lunes"),
    ("day.wd.2", "tuesday|tuesdays", "الثلاثاء|يوم الثلاثاء|ثلاثاء", "dienstag|dienstags", "mardi|mardis", "martes"),
    ("day.wd.3", "wednesday|wednesdays", "الأربعاء|يوم الأربعاء|اربعاء", "mittwoch|mittwochs", "mercredi|mercredis", "miércoles"),
    ("day.wd.4", "thursday|thursdays", "الخميس|يوم الخميس|خميس", "donnerstag|donnerstags", "jeudi|jeudis", "jueves"),
    ("day.wd.5", "friday|fridays", "الجمعة|يوم الجمعة|جمعة", "freitag|freitags", "vendredi|vendredis", "viernes"),
    ("day.wd.6", "saturday|saturdays", "السبت|يوم السبت|سبت", "samstag|samstags|sonnabend", "samedi|samedis", "sábado|sábados"),
]
ROWS += DAY

# The home (core/home*.blood, docs/HOME.md). Stars: what at home, then a number or a time. Names and rooms come from the
# family's Home Assistant; these are only the words around them.
HOME = [
    ("home.on", "turn on *|switch on *|turn * on|switch * on|put on *|put * on|power on *|start *",
     "شغل *|شغّل *|أشعل *|اشعل *|ولع *|أضئ *|اضئ *|ضوي *",
     "schalte * ein|schalte * an|schalt * ein|schalt * an|mach * an|mache * an|* an|* einschalten|* anschalten|starte *",
     "allume *|allumer *|active *|activer *|mets en marche *|démarre *|lance *",
     "enciende *|encender *|prende *|prender *|activa *|activar *|pon en marcha *"),
    ("home.off", "turn off *|switch off *|turn * off|switch * off|shut off *|shut * off|power off *",
     "أطفئ *|اطفئ *|طفي *|أطفي *|اطفي *|طفّي *",
     "schalte * aus|schalt * aus|mach * aus|mache * aus|* aus|* ausschalten",
     "éteins *|éteindre *|coupe *|couper *|désactive *|désactiver *",
     "apaga *|apagar *|desactiva *|desactivar *|desconecta *"),
    ("home.open", "open *|open up *|raise *|pull up *",
     "افتح *|إفتح *|ارفع *|إرفع *",
     "öffne *|öffnen *|mach * auf|mache * auf|* öffnen|* aufmachen|fahr * hoch|fahre * hoch|* hoch",
     "ouvre *|ouvrir *|monte *|remonte *|lève *",
     "abre *|abrir *|sube *|subir *|levanta *"),
    ("home.close", "close *|shut *|lower *|pull down *",
     "أغلق *|اغلق *|سكر *|سكّر *|نزل *|نزّل *|أنزل *|انزل *",
     "schließe *|schließ *|mach * zu|mache * zu|* schließen|* zumachen|fahr * runter|fahre * runter|* runter",
     "ferme *|fermer *|baisse *|descends *|abaisse *",
     "cierra *|cerrar *|baja *|bajar *"),
    ("home.lock", "lock *|lock up *",
     "اقفل *|أقفل *|قفل *|قفّل *",
     "schließ * ab|schließe * ab|sperr * ab|sperre * ab|* abschließen|* absperren|verriegle *|verriegel *",
     "verrouille *|verrouiller *|ferme * à clé|ferme * à clef",
     "cierra * con llave|bloquea *|echa la llave a *|echa el cerrojo a *"),
    ("home.unlock", "unlock *",
     "افتح قفل *|فك قفل *|افتح القفل *",
     "schließ * auf|schließe * auf|sperr * auf|sperre * auf|* aufschließen|* aufsperren|entriegle *|entriegel *",
     "déverrouille *|déverrouiller *|ouvre * à clé",
     "desbloquea *|abre * con llave|quita la llave a *|quita el cerrojo a *"),
    ("home.is", "is *|are *|is * still on|what is *|what's *|how is *|what does * say|check *",
     "هل *|ما حالة *|كيف حال *|ماذا يقول *|كم *",
     "ist *|sind *|ist * noch an|wie ist *|was sagt *|was zeigt *",
     "est ce que *|* est elle *|* est il *|* sont elles *|* sont ils *|* est *|* sont *|comment est *",
     "está *|están *|* está *|* están *|cómo está *|qué marca *"),
    # Taken out of what "is *" names: what it should be is not part of a name.
    ("home.state.words", "on|off|open|closed|shut|locked|unlocked|still|running|lit|now|currently",
     "مقفل|مقفول|مقفله|مغلق|مغلقه|مفتوح|مفتوحه|مضاء|مضاءه|مطفأ|مطفا|يعمل|شغال|مشغل|مشغله|زال|الآن",
     "an|aus|offen|zu|geschlossen|abgeschlossen|verriegelt|auf|noch|eingeschaltet|ausgeschaltet|gerade|jetzt",
     "allumé|allumée|allumés|allumées|éteint|éteinte|éteints|ouvert|ouverte|fermé|fermée|verrouillé|verrouillée|encore|est|sont|elle|il|elles|ils",
     "encendido|encendida|apagado|apagada|abierto|abierta|cerrado|cerrada|todavía|aún|ahora|está|están"),
    ("home.still", "what is still on|what's still on|is anything still on|is something still on|what is on|which lights are on|are any lights on|is anything on|what did i leave on",
     "ما الذي ما زال يعمل|ماذا ما زال يعمل|ماذا ما زال مشغلا|هل هناك شيء مشغل|هل بقي شيء مشغل|أي الأضواء مضاءة|ما المشغل الآن",
     "was ist noch an|was ist noch eingeschaltet|ist noch etwas an|ist noch was an|welche lichter sind an|was läuft noch|was habe ich angelassen",
     "qu'est-ce qui est encore allumé|qu'est-ce qui est allumé|quelque chose est encore allumé|quelles lumières sont allumées|qu'est-ce qui marche encore|qu'est-ce que j'ai laissé allumé",
     "qué sigue encendido|qué está encendido|hay algo encendido|queda algo encendido|qué luces están encendidas|qué dejé encendido"),
    ("home.all.off", "all lights off|all the lights off|turn off all lights|turn off all the lights|switch off all lights|switch off all the lights|turn all the lights off|turn all lights off|lights off everywhere",
     "أطفئ كل الأضواء|اطفئ كل الاضواء|أطفئ جميع الأضواء|طفي كل الأضواء|أطفئ كل الأنوار|طفي كل الأنوار",
     "alle lichter aus|mach alle lichter aus|schalte alle lichter aus|alle lampen aus|überall licht aus|mach überall das licht aus",
     "éteins toutes les lumières|éteindre toutes les lumières|toutes les lumières éteintes|éteins toutes les lampes",
     "apaga todas las luces|apagar todas las luces|apaga todas las lámparas|todas las luces apagadas"),
    ("home.all.on", "all lights on|all the lights on|turn on all lights|turn on all the lights|switch on all lights|switch on all the lights|turn all the lights on",
     "أشعل كل الأضواء|شغل كل الأضواء|أضئ كل الأضواء|أشعل جميع الأضواء|شغل كل الأنوار",
     "alle lichter an|mach alle lichter an|schalte alle lichter ein|schalte alle lichter an|alle lampen an",
     "allume toutes les lumières|allumer toutes les lumières|allume toutes les lampes",
     "enciende todas las luces|encender todas las luces|prende todas las luces"),
    ("home.show", "home|my home|show my home|show the home|show me my home|open home|open my home|my house|show my house|show the house",
     "البيت|بيتي|المنزل|منزلي|اعرض البيت|اعرض بيتي|اعرض المنزل|افتح البيت",
     "zuhause|mein zuhause|zeig mein zuhause|zeige mein zuhause|mein haus|zeig mein haus|zeige das haus",
     "maison|ma maison|montre ma maison|montre la maison|affiche la maison|ouvre la maison",
     "casa|mi casa|muestra mi casa|muéstrame mi casa|enseña mi casa|abre mi casa"),
    ("home.show.one", "show *|show me *|look at *",
     "اعرض *|أرني *|ارني *",
     "zeig *|zeige *|zeig mir *|zeige mir *",
     "montre *|montre moi *|montre-moi *|affiche *",
     "muestra *|muéstrame *|enseña *|enséñame *"),
    # How warm it is inside: outside is the weather's.
    ("home.warm", "how warm is it inside|how warm is it at home|how warm is it in here|what's the temperature inside|what is the temperature inside|what's the temperature at home|what is the temperature at home|the temperature inside|indoor temperature",
     "كم درجة الحرارة في البيت|كم الحرارة في البيت|ما درجة الحرارة في البيت|كم درجة الحرارة في المنزل|درجة الحرارة في البيت",
     "wie warm ist es drinnen|wie warm ist es zuhause|wie warm ist es zu hause|wie warm ist es im haus|wie ist die temperatur drinnen|temperatur drinnen",
     "quelle température fait-il à l'intérieur|quelle température fait-il dans la maison|quelle est la température à l'intérieur|quelle est la température dans la maison|température intérieure",
     "qué temperatura hace dentro|qué temperatura hace en casa|cuál es la temperatura en casa|cuál es la temperatura dentro|temperatura interior"),
    ("home.warm.in", "how warm is it in *|how warm is *|how cold is it in *|what is the temperature in *|what's the temperature in *|temperature in *|how warm is the *",
     "كم درجة الحرارة في *|ما درجة الحرارة في *|كم الحرارة في *|درجة الحرارة في *",
     "wie warm ist es im *|wie warm ist es in der *|wie warm ist es in *|wie warm ist das *|wie warm ist die *|wie warm ist der *|wie kalt ist es im *|temperatur im *|temperatur in der *",
     "quelle température fait-il dans *|quelle est la température dans *|quelle est la température de *|il fait combien dans *|température dans *",
     "qué temperatura hace en *|cuál es la temperatura en *|cuál es la temperatura de *|temperatura en *|cuánto calor hace en *"),
    # A sentence with a number in it that sets something.
    ("home.set", "set|make|put|turn|dim|change|raise|lower|adjust|brightness|volume",
     "اضبط|اجعل|غير|غيّر|خفف|ارفع|خفض|حط",
     "stell|stelle|mach|mache|setze|setz|dimm|dimme|regle|ändere|heize|helligkeit|lautstärke",
     "mets|règle|baisse|monte|fais|change|chauffe|ajuste|luminosité|volume",
     "pon|ajusta|baja|sube|cambia|deja|calienta|brillo|volumen"),
    ("home.fill", "it|to|at|up|down|by",
     "على|إلى|الى|لـ",
     "es|auf|um|hoch|runter",
     "à|a|au|sur|il",
     "a|al|lo"),
    ("home.unit.deg", "degrees|degree|deg|celsius|fahrenheit", "درجة|درجات", "grad", "degrés|degré", "grados|grado"),
    ("home.unit.pct", "percent|per cent|pct", "بالمئة|بالمائة|في المئة", "prozent", "pour cent|pourcent", "por ciento|porciento"),
    # A time: "at 7", "um 19 Uhr". A deed at a time is kept by the computer that talks to the home (core/home_plan.blood).
    ("home.at", "at|around", "عند|الساعة", "um|gegen", "vers", "las|sobre"),
    # What stands before "sunset" or "7 o'clock" and goes with it.
    ("home.when.lead", "at|in|by|around|after|when", "عند|في|بعد|الساعة", "bei|beim|um|gegen|in|nach|am|zum", "à|au|dans|vers|après|quand", "a|al|en|las|la|después|de|sobre|cuando"),
    ("home.clock", "o'clock|am|pm", "صباحا|مساء|مساءً", "uhr", "heures|heure|h", "horas|hora|en punto"),
    ("home.when", "sunset|sunrise|sundown|dusk|dawn|when it gets dark|when i go to bed|bedtime|when i get home|when i come home|when i leave|tonight|tomorrow|later|minutes|minute|hours|hour|every day|every morning|every evening|every night|in the morning|in the evening|at night",
     "الغروب|غروب الشمس|الشروق|شروق الشمس|عندما أنام|عند النوم|عندما أصل إلى البيت|الليلة|غدا|لاحقا|دقائق|دقيقة|ساعة|ساعات|كل يوم|كل صباح|كل مساء|كل ليلة|في الصباح|في المساء",
     "sonnenuntergang|sonnenaufgang|wenn es dunkel wird|wenn ich ins bett gehe|wenn ich schlafen gehe|wenn ich nach hause komme|heute abend|morgen|später|minuten|minute|stunden|stunde|jeden tag|jeden morgen|jeden abend|abends|morgens|nachts",
     "coucher du soleil|lever du soleil|quand il fait nuit|quand je me couche|quand je vais me coucher|quand je rentre|ce soir|demain|plus tard|minutes|minute|heures|heure|tous les jours|chaque jour|chaque soir|le matin|le soir|la nuit",
     "atardecer|anochecer|amanecer|puesta del sol|cuando oscurezca|cuando me acueste|cuando me vaya a dormir|cuando llegue a casa|esta noche|mañana|más tarde|minutos|minuto|horas|hora|cada día|todos los días|cada noche|por la mañana|por la noche"),
    # What can't be noticed: Heme doesn't know when somebody goes to bed. Said so, and nothing is planned.
    ("home.notice", "when i go to bed|when i go to sleep|at bedtime|bedtime|when i get home|when i come home|when i leave|when i wake up|when i get up|when someone comes home|when nobody is home",
     "عندما أنام|عند النوم|عندما أصل إلى البيت|عندما أعود إلى البيت|عندما أخرج|عندما أستيقظ|عندما لا يكون أحد في البيت",
     "wenn ich ins bett gehe|wenn ich schlafen gehe|wenn ich nach hause komme|wenn ich heimkomme|wenn ich gehe|wenn ich aufwache|wenn ich aufstehe|wenn niemand da ist",
     "quand je me couche|quand je vais me coucher|quand je rentre|quand j'arrive à la maison|quand je pars|quand je me réveille|quand je me lève|quand personne n'est là",
     "cuando me acueste|cuando me vaya a dormir|cuando llegue a casa|cuando vuelva a casa|cuando salga|cuando me despierte|cuando me levante|cuando no haya nadie"),
    ("home.sunset", "sunset|sundown|dusk|nightfall|when it gets dark|when the sun goes down|when the sun sets",
     "الغروب|غروب الشمس|عندما يحل الظلام|عندما تغرب الشمس|حين تغرب الشمس",
     "sonnenuntergang|abenddämmerung|dämmerung|wenn es dunkel wird|wenn die sonne untergeht",
     "coucher du soleil|coucher de soleil|crépuscule|tombée de la nuit|quand il fait nuit|quand le soleil se couche",
     "atardecer|anochecer|puesta del sol|puesta de sol|ocaso|cuando oscurezca|cuando se ponga el sol"),
    ("home.sunrise", "sunrise|sunup|dawn|daybreak|when it gets light|when the sun comes up|when the sun rises",
     "الشروق|شروق الشمس|الفجر|عندما تشرق الشمس|حين تشرق الشمس",
     "sonnenaufgang|morgendämmerung|morgengrauen|wenn es hell wird|wenn die sonne aufgeht",
     "lever du soleil|lever de soleil|aube|aurore|quand il fait jour|quand le soleil se lève",
     "amanecer|salida del sol|alba|cuando amanezca|cuando salga el sol"),
    # Which half of the day an hour is meant in: "at 10 pm", "um 7 Uhr abends", "a las 10 de la noche".
    ("home.am", "am|in the morning|morning|this morning", "صباحا|الصبح|في الصباح|صباح", "früh|morgens|am morgen|vormittags", "du matin|le matin|matin", "de la mañana|por la mañana|de la madrugada"),
    ("home.pm", "pm|in the evening|evening|this evening|tonight|at night|in the afternoon|afternoon|this afternoon",
     "مساء|في المساء|الليلة|ليلا|بعد الظهر|العصر",
     "abends|am abend|heute abend|nachmittags|am nachmittag|nachts|in der nacht",
     "du soir|le soir|ce soir|de l'après-midi|l'après-midi|cet après-midi|la nuit|cette nuit",
     "de la tarde|de la noche|por la tarde|por la noche|esta noche|esta tarde"),
    # Days that come back: "every day", "on weekdays", "every Monday", "montags", "los lunes", "كل يوم اثنين".
    ("home.every.day", "every day|each day|daily|everyday|every single day", "كل يوم|يوميا", "jeden tag|täglich|alle tage", "tous les jours|chaque jour|quotidiennement", "todos los días|cada día|diariamente|a diario"),
    ("home.every.weekday", "every weekday|on weekdays|weekdays|each weekday|every working day|on working days|on workdays|monday to friday|from monday to friday",
     "من الاثنين إلى الجمعة|من الاثنين الى الجمعة|من الإثنين إلى الجمعة",
     "werktags|an werktagen|jeden werktag|montag bis freitag|von montag bis freitag|montags bis freitags",
     "en semaine|chaque jour de semaine|les jours de semaine|tous les jours de semaine|du lundi au vendredi|les jours ouvrables",
     "entre semana|los días laborables|cada día laborable|de lunes a viernes|los días de semana"),
    ("home.every.weekend", "every weekend|on weekends|weekends|at the weekend|on the weekend|at weekends",
     "كل عطلة نهاية الأسبوع|في عطلة نهاية الأسبوع|نهاية الأسبوع",
     "am wochenende|jedes wochenende|an wochenenden|wochenends",
     "le week-end|chaque week-end|tous les week-ends|le weekend|chaque weekend|tous les weekends",
     "los fines de semana|cada fin de semana|el fin de semana|fines de semana"),
    ("home.every", "every|each", "كل", "jeden|jede|jedes|alle|immer", "chaque|tous|toutes|les", "cada|todos|todas|los"),
    ("home.and", "and", "و", "und", "et", "y|e"),
    # The word "day" before a weekday's name: "كل يوم اثنين", "يوم الجمعة".
    ("home.day.word", "day", "يوم", "tag", "jour", "día"),
    ("home.day.0", "sunday", "الأحد|أحد", "sonntag", "dimanche", "domingo"),
    ("home.day.1", "monday", "الاثنين|اثنين|الإثنين", "montag", "lundi", "lunes"),
    ("home.day.2", "tuesday", "الثلاثاء|ثلاثاء", "dienstag", "mardi", "martes"),
    ("home.day.3", "wednesday", "الأربعاء|أربعاء", "mittwoch", "mercredi", "miércoles"),
    ("home.day.4", "thursday", "الخميس|خميس", "donnerstag", "jeudi", "jueves"),
    ("home.day.5", "friday", "الجمعة|جمعة", "freitag", "vendredi", "viernes"),
    ("home.day.6", "saturday", "السبت|سبت", "samstag|sonnabend", "samedi", "sábado"),
    # The same days said as habits: "mondays", "montags", "les lundis", "أيام الاثنين".
    ("home.days.0", "sundays", "أيام الأحد", "sonntags", "dimanches", "domingos"),
    ("home.days.1", "mondays", "أيام الاثنين", "montags", "lundis", "los lunes"),
    ("home.days.2", "tuesdays", "أيام الثلاثاء", "dienstags", "mardis", "los martes"),
    ("home.days.3", "wednesdays", "أيام الأربعاء", "mittwochs", "mercredis", "los miércoles"),
    ("home.days.4", "thursdays", "أيام الخميس", "donnerstags", "jeudis", "los jueves"),
    ("home.days.5", "fridays", "أيام الجمعة", "freitags", "vendredis", "los viernes"),
    ("home.days.6", "saturdays", "أيام السبت", "samstags", "samedis", "sábados"),
    ("home.tomorrow", "tomorrow", "غدا|بكرة", "morgen", "demain", "mañana"),
    # "in 20 minutes", "in einer Stunde", "dans 2 heures", "dentro de 10 minutos", "بعد ساعة"
    ("home.in", "in|within", "بعد|خلال", "in", "dans", "en|dentro de"),
    ("home.one", "a|an|one", "واحدة|واحد", "einer|eine|ein", "une|un", "una|un|uno"),
    ("home.minutes", "minutes|minute|mins|min", "دقيقة|دقائق", "minuten|minute|min", "minutes|minute|min", "minutos|minuto|min"),
    ("home.hours", "hours|hour", "ساعة|ساعات", "stunden|stunde", "heures|heure", "horas|hora"),
    ("home.hours.two", "two hours", "ساعتين|ساعتان", "zwei stunden", "deux heures", "dos horas"),
    # What is planned at home, and taking a plan away.
    ("home.plans", "what is planned at home|what's planned at home|what is planned|what's planned|what are the plans at home|show the plans at home|my plans at home|plans at home|what will happen at home|what is set at home",
     "ما المخطط في البيت|ما هو المخطط في البيت|ما المخطط له في البيت|ما الخطط في البيت|خطط البيت|ماذا سيحدث في البيت",
     "was ist zu hause geplant|was ist geplant|was ist im haus geplant|welche pläne gibt es zu hause|pläne zu hause|was passiert zu hause",
     "qu'est-ce qui est prévu à la maison|qu'est-ce qui est prévu|quels sont les plans à la maison|les plans de la maison|que va-t-il se passer à la maison",
     "qué está planeado en casa|qué está programado en casa|qué hay programado en casa|qué está programado|los planes de la casa|qué va a pasar en casa"),
    ("home.today", "what happens at home today|what will happen at home today|what is happening at home today|what is planned at home today|what's planned at home today|what is planned today|what's planned today|home today",
     "ماذا يحدث في البيت اليوم|ماذا سيحدث في البيت اليوم|ما المخطط في البيت اليوم|ما المخطط اليوم",
     "was passiert heute zu hause|was ist heute zu hause geplant|was ist heute geplant|was passiert heute im haus",
     "que se passe-t-il à la maison aujourd'hui|qu'est-ce qui est prévu à la maison aujourd'hui|qu'est-ce qui est prévu aujourd'hui",
     "qué pasa hoy en casa|qué va a pasar hoy en casa|qué está programado hoy en casa|qué está programado hoy"),
    ("home.unplan.on", "stop turning on *|stop turning * on|stop switching on *|stop switching * on|don't turn on * any more|don't turn on * anymore|no longer turn on *",
     "توقف عن تشغيل *|لا تشغل * بعد الآن|لا تشغّل * بعد الآن",
     "schalte * nicht mehr ein|schalte * nicht mehr an|mach * nicht mehr an|* nicht mehr einschalten|* nicht mehr anschalten",
     "arrête d'allumer *|n'allume plus *|ne plus allumer *",
     "deja de encender *|ya no enciendas *|no enciendas más *"),
    ("home.unplan.off", "stop turning off *|stop turning * off|stop switching off *|stop switching * off|don't turn off * any more|don't turn off * anymore|no longer turn off *",
     "توقف عن إطفاء *|لا تطفئ * بعد الآن",
     "schalte * nicht mehr aus|mach * nicht mehr aus|* nicht mehr ausschalten",
     "arrête d'éteindre *|n'éteins plus *|ne plus éteindre *",
     "deja de apagar *|ya no apagues *|no apagues más *"),
    ("home.unplan.open", "stop opening *|don't open * any more|don't open * anymore", "توقف عن فتح *|لا تفتح * بعد الآن", "öffne * nicht mehr|* nicht mehr öffnen|mach * nicht mehr auf", "arrête d'ouvrir *|n'ouvre plus *", "deja de abrir *|ya no abras *"),
    ("home.unplan.close", "stop closing *|don't close * any more|don't close * anymore", "توقف عن إغلاق *|لا تغلق * بعد الآن", "schließe * nicht mehr|* nicht mehr schließen|mach * nicht mehr zu", "arrête de fermer *|ne ferme plus *", "deja de cerrar *|ya no cierres *"),
    ("home.unplan", "cancel the plan for *|take away the plan for *|remove the plan for *|delete the plan for *|stop the plan for *|cancel the plans for *",
     "ألغ خطة *|ألغِ خطة *|احذف خطة *|أوقف خطة *",
     "lösche den plan für *|entferne den plan für *|streiche den plan für *|plan für * löschen",
     "annule le plan pour *|supprime le plan pour *|enlève le plan pour *",
     "cancela el plan de *|quita el plan de *|borra el plan de *|elimina el plan de *"),
    # Words around a name that don't name it, besides "small": "the light in the kitchen".
    ("home.of", "in|of|at|from|for|inside", "في|فى|من", "im|in|vom|von|am|beim|zum|zur|drinnen", "dans|en|à|chez", "en|de|dentro"),
    # A word that means more than one: "lights", "all".
    ("home.many", "lights|lamps|bulbs|all|everything", "الأضواء|أضواء|الأنوار|أنوار|كل|جميع|اضواء|انوار", "lichter|lampen|alle|alles", "lumières|lampes|toutes|tous", "luces|lámparas|todas|todos"),
    # Kinds of things, by the words left after "the" and the Arabic "ال" are gone.
    ("home.kind.light", "light|lights|lamp|lamps|bulb|bulbs|lighting", "ضوء|نور|اضواء|انوار|أضواء|أنوار|مصباح|لمبة|إضاءة|الضوء|النور", "licht|lichter|lampe|lampen|leuchte|leuchten|beleuchtung", "lumière|lumières|lampe|lampes|éclairage|ampoule|lustre|plafonnier", "luz|luces|lámpara|lámparas|bombilla|foco|iluminación"),
    ("home.kind.heat", "heating|heater|heat|thermostat|radiator|radiators|ac|aircon|climate", "تدفئة|التدفئة|دفاية|سخان|مكيف|تكييف|ثرموستات", "heizung|thermostat|heizkörper|klima|klimaanlage", "chauffage|thermostat|radiateur|radiateurs|clim|climatisation", "calefacción|termostato|radiador|calefactor|clima"),
    ("home.kind.cover", "blinds|blind|shutters|shutter|curtains|curtain|awning|shades|shade", "ستائر|ستارة|الستائر|شيش|الشيش|برداية", "rollo|rollos|rollladen|rolladen|jalousie|jalousien|vorhang|vorhänge|markise", "volet|volets|store|stores|rideau|rideaux", "persiana|persianas|cortina|cortinas|toldo"),
    ("home.kind.switch", "plug|plugs|socket|outlet|switch", "مقبس|قابس|فيشة", "steckdose|stecker|schalter", "prise|prises|interrupteur", "enchufe|interruptor"),
    ("home.kind.lock", "lock|door|deadbolt", "قفل|باب|الباب", "schloss|tür|haustür|türschloss", "serrure|porte|verrou", "cerradura|puerta|cerrojo"),
    ("home.kind.garage", "garage|gate", "كراج|جراج|مرآب|بوابة|البوابة", "garage|garagentor|tor", "garage|portail", "garaje|cochera|portón"),
    ("home.kind.media", "tv|television|speaker|speakers|stereo", "تلفزيون|التلفزيون|تلفاز|التلفاز|سماعة", "fernseher|tv|lautsprecher", "télé|télévision|tv|enceinte", "tele|televisión|tv|altavoz"),
    ("home.kind.fan", "fan|fans|ventilator", "مروحة|المروحة", "ventilator|lüfter", "ventilateur", "ventilador"),
    ("home.kind.alarm", "security|burglar", "إنذار|الإنذار", "alarmanlage", "alarme", "seguridad"),
    ("home.kind.water", "water|valve|boiler", "ماء|الماء|مياه|المياه|محبس", "wasser|ventil|boiler|warmwasser", "eau|vanne|ballon", "agua|válvula|calentador|termo"),
    ("home.kind.scene", "scene|mood", "مشهد", "szene", "scène|ambiance", "escena|ambiente"),
    ("home.kind.temperature", "temperature|warm|cold|degrees", "حرارة|الحرارة|درجة", "temperatur|warm|kalt", "température|chaud|froid", "temperatura|calor|frío"),
    ("home.kind.window", "window|windows", "نافذة|النافذة|شباك|الشباك|نوافذ|شبابيك", "fenster", "fenêtre|fenêtres", "ventana|ventanas"),
]
ROWS += HOME

# Agents on a computer of the circle (core/agents.blood).
AGENTS = [
    ("agents.show", "what are my agents doing|what are the agents doing|what is my agent doing|how are my agents|my agents|show my agents|show me my agents|show the agents|open agents|agents",
     "ماذا يفعل وكلائي|ماذا يفعل الوكلاء|ماذا يفعل وكيلي|وكلائي|أرني وكلائي|اعرض الوكلاء|الوكلاء",
     "was machen meine agenten|was machen die agenten|was macht mein agent|meine agenten|zeig meine agenten|zeig mir meine agenten|agenten",
     "que font mes agents|que font les agents|que fait mon agent|mes agents|montre mes agents|montre-moi mes agents|agents",
     "qué hacen mis agentes|qué hacen los agentes|qué hace mi agente|mis agentes|muestra mis agentes|enséñame mis agentes|agentes"),
    ("agents.stop.all", "stop all agents|stop all my agents|stop my agents|stop the agents",
     "أوقف كل الوكلاء|أوقف جميع الوكلاء|أوقف وكلائي",
     "stopp alle agenten|stoppe alle agenten|halte alle agenten an|stoppe meine agenten",
     "arrête tous les agents|arrête tous mes agents|arrête mes agents",
     "detén todos los agentes|para todos los agentes|detén mis agentes"),
    ("agents.start", "start an agent|start a new agent|new agent",
     "شغل وكيلا|شغل وكيلا جديدا|ابدأ وكيلا جديدا|وكيل جديد",
     "starte einen agenten|starte einen neuen agenten|neuer agent",
     "lance un agent|lance un nouvel agent|nouvel agent",
     "inicia un agente|inicia un nuevo agente|nuevo agente"),
    ("agents.start.in", "start an agent in *|start an agent on *|start a new agent in *|new agent in *",
     "شغل وكيلا في *|ابدأ وكيلا في *",
     "starte einen agenten in *|starte einen agenten im projekt *|neuer agent in *",
     "lance un agent dans *|lance un agent sur *|nouvel agent dans *",
     "inicia un agente en *|nuevo agente en *"),
]
ROWS += AGENTS

# What the person told Heme (core/know.blood), and what needs them (core/needs.blood).
KNOW = [
    ("know.keep", "remember that *|always remember that *|please remember that *|don't forget that *|do not forget that *|never forget that *|keep in mind that *|you should know that *|bear in mind that *",
     "تذكر أن *|تذكري أن *|لا تنس أن *|لا تنسي أن *|اعلم أن *|احفظ أن *|ضع في بالك أن *",
     "merk dir dass *|merke dir dass *|merken sie sich dass *|denk daran dass *|denk dran dass *|denken sie daran dass *|vergiss nicht dass *|vergessen sie nicht dass *|behalte dass *|du sollst wissen dass *|merk dir *|merke dir *",
     "souviens-toi que *|souvenez-vous que *|retiens que *|retenez que *|rappelle-toi que *|n'oublie pas que *|n'oubliez pas que *|sache que *",
     "recuerda que *|recuerde que *|acuérdate de que *|no olvides que *|no olvide que *|ten en cuenta que *|que sepas que *"),
    # Without "that", only when a whole sentence follows.
    ("know.keep.bare", "remember *|don't forget *|keep in mind *", "تذكر *", "denk daran *", "retiens *", "recuerda *"),
    ("know.and", "and that|and also", "وأن", "und dass", "et que", "y que"),
    ("know.ask", "what do you know about me|what do you know of me|what do you remember about me|what do you remember|what have you remembered|what did i tell you|what have i told you|what did i ask you to remember|what did i tell you to remember|show what you know about me|show me what you know about me|what you know about me|what you told me|what i told you|your memory|show your memory|show me your memory|what is in your memory|what's in your memory",
     "ماذا تعرف عني|ما الذي تعرفه عني|ماذا تعرفين عني|ماذا تتذكر عني|ماذا تتذكر|ماذا قلت لك|أرني ما تعرفه عني|ذاكرتك|أرني ذاكرتك",
     "was weißt du über mich|was wissen sie über mich|was weißt du von mir|was hast du dir gemerkt|was haben sie sich gemerkt|was habe ich dir gesagt|was habe ich dir erzählt|was hast du dir über mich gemerkt|zeig was du über mich weißt|zeig mir was du über mich weißt|dein gedächtnis|zeig dein gedächtnis",
     "que sais-tu de moi|que savez-vous de moi|qu'est-ce que tu sais de moi|qu'est-ce que tu sais sur moi|que sais-tu sur moi|qu'est-ce que tu as retenu|que te rappelles-tu|qu'est-ce que je t'ai dit|montre ce que tu sais de moi|montre-moi ce que tu sais de moi|ta mémoire|montre ta mémoire",
     "qué sabes de mí|qué sabe de mí|qué sabes sobre mí|qué recuerdas de mí|qué recuerdas|qué te he dicho|qué te dije|muestra lo que sabes de mí|muéstrame lo que sabes de mí|tu memoria|muestra tu memoria"),
    ("know.about", "what do you know about *|what do you remember about *|what did i tell you about *|what have i told you about *|do you remember *",
     "ماذا تعرف عن *|ماذا تتذكر عن *|ماذا قلت لك عن *", "was weißt du über *|was wissen sie über *|was habe ich dir über * gesagt|was habe ich dir über * erzählt|was hast du dir über * gemerkt",
     "que sais-tu de *|que sais-tu sur *|qu'est-ce que tu sais de *|qu'est-ce que tu sais sur *|qu'est-ce que je t'ai dit sur *|qu'est-ce que je t'ai dit de *", "qué sabes de *|qué sabes sobre *|qué recuerdas de *|qué te dije de *|qué te dije sobre *|qué te he dicho de *"),
    ("know.forget", "forget that *|forget what i told you about *|forget what you know about *|forget what i said about *|don't remember that *|you can forget that *",
     "انس أن *|انس ما قلته لك عن *|انس ما تعرفه عن *", "vergiss dass *|vergessen sie dass *|vergiss was ich dir über * gesagt habe|vergiss was ich dir über * erzählt habe|vergiss was du über * weißt",
     "oublie que *|oubliez que *|oublie ce que je t'ai dit sur *|oublie ce que tu sais sur *|oublie ce que tu sais de *", "olvida que *|olvide que *|olvida lo que te dije de *|olvida lo que te dije sobre *|olvida lo que sabes de *"),
    ("know.clear", "forget everything about me|forget everything you know about me|forget all about me|forget everything i told you|forget everything you remember|clear your memory|empty your memory|delete your memory",
     "انس كل شيء عني|انس كل ما تعرفه عني|انس كل ما قلته لك|امسح ذاكرتك", "vergiss alles über mich|vergiss alles was du über mich weißt|vergiss alles was ich dir gesagt habe|lösche dein gedächtnis|leere dein gedächtnis",
     "oublie tout sur moi|oublie tout ce que tu sais de moi|oublie tout ce que tu sais sur moi|oublie tout ce que je t'ai dit|efface ta mémoire|vide ta mémoire", "olvida todo sobre mí|olvida todo lo que sabes de mí|olvida todo lo que te he dicho|olvida todo lo que te dije|borra tu memoria"),
    # The word between what a sentence is about and what it says of it.
    ("know.is", "is|are|was|were|has|have|likes|like|loves|hates|lives|live|works|work|needs|takes|goes|go|sleeps|eats|drinks|speaks|stands|lies|costs|belongs|starts|ends|opens|closes|wants|can|can't|cannot|doesn't|don't|must|called|cannot|am",
     "هو|هي|كان|كانت|يحب|تحب|يكره|تكره|يسكن|تسكن|يعمل|تعمل|عنده|عندها|لديه|لديها", "ist|sind|war|waren|hat|haben|mag|mögen|liebt|hasst|wohnt|wohnen|arbeitet|braucht|heißt|liegt|steht|kostet|gehört|schläft|isst|trinkt|kann|darf|muss|bin|habe|wohne|heiße",
     "est|sont|était|a|ont|aime|aiment|déteste|habite|habitent|travaille|s'appelle|appelle|dort|mange|boit|coûte|se trouve|trouve|peut|doit|suis|ai|commence|finit", "es|son|está|están|era|tiene|tienen|vive|viven|trabaja|necesita|se llama|llama|duerme|come|bebe|cuesta|puede|debe|soy|tengo|vivo|odia|gusta"),
    ("know.secret", "password|passwords|passcode|pin|code|codes|combination|iban|puk", "كلمة|رمز|الرمز|الباسورد|باسورد|رقمي", "passwort|kennwort|passwörter|geheimzahl|zahlencode|türcode|zugangscode|wlan-passwort",
     "code|mot|codes|combinaison", "contraseña|clave|código|combinación"),
    ("know.asks", "what|what's|whats|who|who's|whos|which|how|where|where's|wheres|when|when's|whens", "ما|ماذا|من|كم|أين|وين|متى|كيف", "was|wer|wen|wem|welche|welcher|welches|wie|wo|wann|wogegen|worauf", "que|qui|quel|quelle|quels|quelles|comment|où|quand|combien|quoi|à", "qué|quién|cuál|cuáles|cómo|dónde|cuándo|cuánto|a"),
    ("know.asks.where", "where|where's|wheres", "أين|وين", "wo", "où", "dónde"),
    ("know.asks.when", "when|when's|whens", "متى", "wann", "quand", "cuándo"),
    ("know.place", "in|on|at|under|behind|next|beside|near|above|below|inside|between|over|with|lives|by", "في|على|تحت|خلف|وراء|بجانب|عند|فوق|بين|داخل|قرب", "in|im|auf|unter|hinter|neben|bei|beim|über|am|an|zwischen|vor|wohnt",
     "dans|sur|sous|derrière|à|au|chez|près|devant|entre|habite|côté", "en|sobre|bajo|debajo|detrás|junto|cerca|encima|entre|vive|al"),
    # Words of a question that don't say what it is about.
    ("know.idle", "do|does|did|i|you|he|she|it|we|they|me|him|them|to|of|for|a|an|his|her|their|be|been|again|now|size's|name's|what|who|which|how|much|many|long|old|with|about|in|on|at|from|by|and|kind|sort|there",
     "هل|أنا|أنت|من|إلى|عن|في|على|و|أي", "ich|du|er|sie|es|wir|ihr|ein|eine|einen|zu|von|für|noch|mal|sein|seine|ihre|und|mit|auf|an|in|im|gegen|viel|viele|alt|lang|denn|eigentlich|mir|mich|uns",
     "je|tu|il|elle|on|nous|vous|un|une|à|pour|et|avec|en|sur|dans|contre|son|sa|ses|quel|quelle|que|qui|déjà|est-ce|ce|cela|y|t|m", "yo|tú|él|ella|nosotros|un|una|a|para|y|con|en|sobre|su|sus|que|qué|me|te|se|lo|ya"),
    ("needs", "what needs me|what needs my attention|what needs an answer|does anything need me|does anybody need me|does anyone need me|is anything waiting|is anything waiting for me|is anyone waiting for me|anything for me|anything new|is there anything new|is there anything for me|what is waiting|what's waiting|what is waiting for me|what's waiting for me|what's new|what is new|what did i miss|do i have to answer anything|my notifications|show my notifications|notifications|do i have notifications|any notifications|what do i have to answer|what needs you",
     "ماذا يحتاجني|ما الذي يحتاجني|ما الذي ينتظرني|ما الذي ينتظر|ماذا ينتظرني|هل هناك شيء جديد|هل من جديد|ما الجديد|ماذا فاتني|إشعاراتي|الإشعارات|هل ينتظرني شيء|هل ينتظرني أحد",
     "was braucht mich|wer braucht mich|was wartet auf mich|was wartet|was wartet noch|wartet etwas auf mich|wartet jemand auf mich|gibt es etwas neues|gibt's was neues|was gibt es neues|was gibt's neues|was habe ich verpasst|muss ich etwas beantworten|benachrichtigungen|meine benachrichtigungen|zeig meine benachrichtigungen",
     "qu'est-ce qui m'attend|qui m'attend|qu'est-ce qui attend|qu'est-ce qui a besoin de moi|quelque chose m'attend|y a-t-il du nouveau|quoi de neuf|qu'est-ce que j'ai manqué|qu'est-ce que j'ai raté|notifications|mes notifications|montre mes notifications|dois-je répondre à quelque chose",
     "qué me espera|qué me necesita|quién me espera|qué está esperando|hay algo nuevo|qué hay de nuevo|qué me he perdido|qué me perdí|notificaciones|mis notificaciones|muestra mis notificaciones|tengo que responder algo|hay algo para mí"),
]
ROWS += KNOW
# AI programs on this computer (core/aipass_desk.blood). A sentence opens the view or fills it in; it never allows.
AIDOOR = [
    ("ai.show", "which ais can see my things|which ai can see my things|which ai programs can see my things|what can ais see|what can the ai see|what do the ais see|ai programs|show the ai programs",
     "أي برامج الذكاء الاصطناعي ترى أشيائي|أي ذكاء اصطناعي يرى أشيائي|ماذا يرى الذكاء الاصطناعي|برامج الذكاء الاصطناعي",
     "welche kis sehen meine sachen|welche ki sieht meine sachen|welche kis können meine sachen sehen|welche ki kann meine sachen sehen|welche ki-programme sehen meine sachen|was sieht die ki|ki-programme",
     "quelles ia voient mes affaires|quelle ia voit mes affaires|quelles ia peuvent voir mes affaires|que voit l'ia|que voient les ia|programmes d'ia",
     "qué ia ven mis cosas|qué ia ve mis cosas|qué ia pueden ver mis cosas|qué ve la ia|qué ven las ia|programas de ia"),
    # Who, then what and for how long. The words after the second star are looked through for an area and a time.
    ("ai.allow", "* may see *|* can see *|let * see *|allow * to see *",
     "* يمكنه رؤية *|* يمكنه أن يرى *|دع * يرى *|اسمح ل* برؤية *|اسمح ل* أن يرى *",
     "* darf * sehen|* kann * sehen|* darf * lesen",
     "* peut voir *|laisse * voir *|autorise * à voir *",
     "* puede ver *|deja que * vea *|permite que * vea *"),
    ("ai.area.calendar", "calendar|appointments|reminders", "تقويم|التقويم|تقويمي|المواعيد|مواعيدي", "kalender|termine", "calendrier|agenda", "calendario|citas"),
    ("ai.area.lists", "list|lists", "قائمة|القوائم|قوائمي", "liste|listen", "liste|listes", "lista|listas"),
    ("ai.area.notes", "note|notes", "ملاحظة|الملاحظات|ملاحظاتي", "notiz|notizen", "note|notes", "nota|notas"),
    ("ai.for.day", "a day|one day|1 day|today", "يوم|ليوم|يوما|اليوم", "einen tag|ein tag|1 tag|heute", "un jour|une journée|1 jour|aujourd'hui", "un día|1 día|hoy"),
    ("ai.for.month", "a month|one month|1 month|30 days", "شهر|لشهر|شهرا", "einen monat|ein monat|1 monat|30 tage", "un mois|1 mois|30 jours", "un mes|1 mes|30 días"),
    ("ai.back", "take it back from the ai|take it back from the ais|no ai may see my things|the ai may see nothing",
     "اسحب الإذن من الذكاء الاصطناعي|لا يرى الذكاء الاصطناعي شيئا",
     "nimm es der ki weg|keine ki darf meine sachen sehen|die ki darf nichts mehr sehen",
     "retire-le à l'ia|aucune ia ne peut voir mes affaires|l'ia ne peut plus rien voir",
     "quítaselo a la ia|ninguna ia puede ver mis cosas|la ia ya no puede ver nada"),
    # While the person looks at the passes, "take it back" is about them and not about the last thing done.
    ("ai.back.here", "take it back|take that back|take back", "اسحب الإذن|اسحبه", "nimm es zurück|nimm das zurück|zurücknehmen", "retire-le|retire ça|reprends-le", "retíralo|retira eso|quítaselo"),
    ("ai.back.one", "* may not see my things any more|* may not see my things anymore|* may no longer see my things|* may see nothing|take it back from *",
     "* لا يرى أشيائي بعد الآن|اسحب الإذن من *",
     "* darf meine sachen nicht mehr sehen|* darf nichts mehr sehen",
     "* ne peut plus voir mes affaires|* ne peut plus rien voir",
     "* ya no puede ver mis cosas|* ya no puede ver nada"),
]
ROWS += AIDOOR
# Keys for services on the web (core/keyring.blood). A sentence only opens the page: it never gives a key or a yes.
ROWS += [
    ("keys.show", "keys for services|keys for my services|my service keys|show my keys for services|which keys do you keep|which keys do you have|my api keys|show my api keys",
     "مفاتيح الخدمات|مفاتيح خدماتي|أرني مفاتيح الخدمات|أي مفاتيح تحفظ",
     "schlüssel für dienste|meine schlüssel für dienste|zeig die schlüssel für dienste|welche schlüssel bewahrst du auf|welche schlüssel hast du|meine api-schlüssel",
     "clés des services|mes clés des services|montre les clés des services|quelles clés gardes-tu|quelles clés as-tu|mes clés api",
     "claves de servicios|mis claves de servicios|muestra las claves de servicios|qué claves guardas|qué claves tienes|mis claves api"),
]

def fold(s):
    out = []
    for ch in s:
        c = ord(ch)
        if c < 0xA0:
            out.append(chr(c + 32) if 65 <= c <= 90 else ch)
            continue
        small = c + 32 if 0xC0 <= c <= 0xDE and c != 0xD7 else c
        if 0xE0 <= small <= 0xE5: out.append("a")
        elif 0xE8 <= small <= 0xEB: out.append("e")
        elif 0xEC <= small <= 0xEF: out.append("i")
        elif 0xF2 <= small <= 0xF6: out.append("o")
        elif 0xF9 <= small <= 0xFC: out.append("u")
        elif 0x64B <= c <= 0x652: pass
        elif 0x660 <= c <= 0x669: out.append(chr(c - 0x660 + 48))
        else:
            out.append({0xE7: "c", 0xF1: "n", 0xDF: "ss", 0x152: "oe", 0x153: "oe", 0x622: "ا", 0x623: "ا", 0x625: "ا", 0x629: "ه", 0x649: "ي", 0x640: "",
                        0x61F: " ", 0x60C: " ", 0x61B: " ", 0xBF: " ", 0xA1: " ", 0x2019: "'"}.get(small, chr(small)))
    return "".join(out)



# What Heme is doing follows the person (core/follows.blood, core/follows_carry.blood, docs/FOLLOWS.md). A star in
# "follow.to" is a device: its name, or what kind it is.
FOLLOWS = [
    ("follow.what", "what are you doing for me|what are you doing for me now|what are you working on|what are you working on for me|what is running|what's running|what is running now|what is still running|what's still running|is my answer ready|what did i ask for|what did i ask you",
     "ماذا تفعل لي|ماذا تفعل لي الآن|على ماذا تعمل|ما الذي يعمل الآن|ما الذي ما زال يعمل|هل جوابي جاهز|ماذا طلبت منك",
     "was machst du gerade für mich|was machst du für mich|woran arbeitest du|woran arbeitest du gerade|was läuft gerade|was läuft noch|was läuft gerade noch|ist meine antwort fertig|ist meine antwort da|was habe ich gefragt",
     "que fais-tu pour moi|qu'est-ce que tu fais pour moi|sur quoi travailles-tu|qu'est-ce qui tourne|qu'est-ce qui est en cours|qu'est-ce qui tourne encore|ma réponse est-elle prête|est-ce que ma réponse est prête|qu'est-ce que j'ai demandé",
     "qué estás haciendo por mí|qué estás haciendo para mí|en qué estás trabajando|qué está en marcha|qué sigue en marcha|está lista mi respuesta|ya está mi respuesta|qué te pedí"),
    ("follow.here", "carry on here|continue here|go on here|pick up here|pick it up here|take over here|i'll carry on here|i will carry on here|i'll continue here|i will continue here|continue on this device|carry on on this device|carry on where i was|continue where i left off|pick up where i left off|bring it over here",
     "أكمل هنا|تابع هنا|واصل هنا|سأكمل هنا|أكمل على هذا الجهاز|تابع على هذا الجهاز|أكمل من حيث توقفت|تابع من حيث توقفت",
     "hier weitermachen|mach hier weiter|weiter hier|hier weiter|ich mache hier weiter|hier fortsetzen|auf diesem gerät weitermachen|weitermachen wo ich war|da weitermachen wo ich war|mach da weiter wo ich war",
     "continuer ici|continue ici|je continue ici|reprendre ici|reprends ici|on continue ici|continuer sur cet appareil|reprendre où j'en étais|reprends où j'en étais",
     "seguir aquí|sigue aquí|continuar aquí|continúa aquí|sigo aquí|retomar aquí|seguir en este dispositivo|seguir donde lo dejé|continuar donde lo dejé|sigue donde lo dejé"),
    ("follow.to", "take this to *|take it to *|move this to *|move it to *|send this to *|send it to *|bring this to *|put this on *|put it on *|open this on *|open it on *|show this on *|show it on *|continue on *|continue this on *|carry on on *|carry this on on *|go on on *|i'll continue on *|i will continue on *|hand this to *|hand it to *|hand this over to *",
     "انقل هذا إلى *|انقله إلى *|انقل هذا الى *|انقله الى *|أرسل هذا إلى *|أرسله إلى *|افتح هذا على *|افتحه على *|أكمل على *|تابع على *|واصل على *|سأكمل على *",
     "bring das auf *|bring das zu *|bring das zum *|schick das auf *|schick das an *|schick das zum *|öffne das auf *|öffne das am *|zeig das auf *|zeig das am *|weiter auf *|weiter am *|mach auf * weiter|mach am * weiter|auf * weitermachen|am * weitermachen|auf * fortsetzen|nimm das mit auf *|ich mache auf * weiter|ich mache am * weiter",
     "envoie ça sur *|envoie ça à *|envoie ça au *|mets ça sur *|ouvre ça sur *|montre ça sur *|continuer sur *|continue sur *|je continue sur *|reprendre sur *|reprends sur *|passe ça sur *|passe ça à *|passe ça au *",
     "lleva esto a *|lleva esto al *|llévalo a *|llévalo al *|manda esto a *|manda esto al *|pasa esto a *|pasa esto al *|pásalo a *|pásalo al *|abre esto en *|ábrelo en *|seguir en *|sigue en *|continuar en *|continúa en *|sigo en *"),
    # About the work that is shown above the prompt, where its buttons can't be pressed.
    ("follow.show", "show it|show me|show the answer|show me the answer|read it|read it to me|what is the answer|what's the answer", "أرني الجواب|أظهر الجواب|اقرأه|اقرأه لي|ما الجواب", "zeig die antwort|zeig mir die antwort|zeig es|lies es vor|lies vor|was ist die antwort", "montre la réponse|montre-moi la réponse|montre-le|lis-le|lis-la|quelle est la réponse", "muestra la respuesta|muéstrame la respuesta|muéstralo|léelo|léemelo|cuál es la respuesta"),
    ("follow.do.here", "do it here|do it on this device|do that here|ask it here", "افعله هنا|افعله على هذا الجهاز|اسأل هنا", "mach es hier|tu es hier|mach das hier|auf diesem gerät machen", "fais-le ici|fais ça ici|fais-le sur cet appareil", "hazlo aquí|haz eso aquí|hazlo en este dispositivo"),
    ("follow.drop", "forget it|forget that|never mind|let it go|i don't need it any more|i don't need it anymore", "انس ذلك|انسه|لا يهم|لم أعد أحتاجه", "vergiss es|vergiss das|schon gut|ich brauche es nicht mehr", "oublie ça|oublie-le|laisse tomber|je n'en ai plus besoin", "olvídalo|olvida eso|déjalo|ya no lo necesito"),
    # What kind of device somebody means, when no device has that name.
    ("follow.dev.phone", "phone|mobile|cell|cellphone|smartphone|iphone", "هاتف|هاتفي|الهاتف|جوال|جوالي|الجوال|موبايل|موبايلي|الموبايل", "handy|telefon|smartphone|iphone", "téléphone|portable|smartphone|iphone|mobile", "teléfono|móvil|celular|smartphone|iphone"),
    ("follow.dev.watch", "watch|smartwatch|wrist", "ساعة|ساعتي|الساعة", "uhr|armbanduhr|smartwatch", "montre", "reloj"),
    ("follow.dev.computer", "computer|pc|laptop|desktop|mac|notebook", "حاسوب|حاسوبي|الحاسوب|كمبيوتر|كمبيوتري|الكمبيوتر|لابتوب|اللابتوب", "computer|rechner|pc|laptop|notebook|mac", "ordinateur|ordi|pc|mac", "ordenador|computadora|computador|portátil|pc|mac"),
    ("follow.dev.tablet", "tablet|ipad|pad", "لوح|لوحي|اللوح|تابلت|التابلت|آيباد|الآيباد", "tablet|ipad", "tablette|ipad", "tableta|tablet|ipad"),
]
ROWS += FOLLOWS


MARKS = [".", ",", "!", "?", ":", ";", '"', "'", "(", ")", "؟", "،", "؛"]


def bare(w):
    """`moving_bare_word`: a word without the marks at its ends."""
    for _ in range(8):
        n = len(w)
        for m in MARKS:
            if w.startswith(m): w = w[len(m):]
            if w.endswith(m): w = w[:len(w) - len(m)]
        if len(w) == n: break
    return w


def words(folded):
    """`said_split`: "l'" and "qu'" stand apart, and no other apostrophe is kept."""
    out = []
    for raw in folded.replace("’", "'").replace("‘", "'").replace("-", " ").split():
        w = bare(raw)
        if not w: continue
        cut = w.find("'")
        if cut >= 0 and len(w) - cut - 1 >= 2 and (cut == 1 and w[0] != "i" or cut == 2 and w.startswith("qu")):
            out += [w[:cut], w[cut + 1:].replace("'", "")]
        else: out.append(w.replace("'", ""))
    return out

# The family (core/family.blood, core/mayi_desk.blood, core/doing.blood, docs/FAMILY.md). The `kids.pic.` rows are the
# words a step's picture is found by: a whole step, two words of it or one.
FAMILY = [
    ("kids.at", "at|by", "الساعة|في|عند", "um|bis", "à|vers", "a|las|la"),
    ("kids.pic.brush", "teeth|brush teeth|toothbrush|brush", "أسنان|الأسنان|فرشاة|تنظيف الأسنان", "zähne|zähne putzen|zähneputzen|zahnbürste", "dents|brosse|brosse à dents", "dientes|cepillo|cepillarse"),
    ("kids.pic.shirt", "clothes|get dressed|dressed|dress|shirt|pyjamas|pajamas|pjs|uniform", "ملابس|الملابس|بيجامة|البيجامة|قميص|لبس", "anziehen|kleidung|schlafanzug|pyjama|hemd|umziehen", "habits|habiller|vêtements|pyjama", "ropa|vestirse|pijama|camisa"),
    ("kids.pic.shoe", "shoes|shoe|boots", "أحذية|الحذاء|حذاء", "schuhe|schuh|stiefel", "chaussures|chaussure|bottes", "zapatos|zapato|botas"),
    ("kids.pic.bag", "bag|schoolbag|school bag|backpack", "حقيبة|الحقيبة|شنطة", "tasche|schultasche|ranzen|rucksack", "sac|cartable", "mochila|bolsa"),
    ("kids.pic.bed", "bed|sleep|go to bed|make bed|nap", "سرير|السرير|النوم|نوم", "bett|schlafen|ins bett", "lit|dormir|au lit", "cama|a la cama|acostarse"),
    ("kids.pic.moon", "light off|lights off|light out|lights out|good night|goodnight|night", "إطفاء النور|النور|تصبح على خير", "licht aus|gute nacht|nacht", "lumière éteinte|éteindre|bonne nuit|lumière", "luz apagada|apagar la luz|buenas noches|luz"),
    ("kids.pic.book", "story|book|read|reading|homework", "قصة|القصة|كتاب|قراءة|واجب|الواجب", "geschichte|buch|lesen|vorlesen|hausaufgaben", "histoire|livre|lire|lecture|devoirs", "cuento|libro|leer|lectura|deberes|tarea"),
    ("kids.pic.plate", "breakfast|dinner|lunch|supper|eat|snack", "فطور|الفطور|عشاء|العشاء|غداء|أكل", "frühstück|abendessen|mittagessen|essen", "petit déjeuner|dîner|déjeuner|manger|goûter", "desayuno|cena|comida|almuerzo|comer|merienda"),
    ("kids.pic.glass", "drink|water|milk", "ماء|شرب|حليب", "trinken|wasser|milch", "boire|eau|lait", "beber|agua|leche"),
    ("kids.pic.drop", "bath|shower|wash|wash hands|wash face|toilet|potty", "حمام|الحمام|استحمام|غسل|غسل اليدين", "baden|duschen|waschen|hände waschen|toilette|dusche", "bain|douche|laver|toilettes|mains", "baño|ducha|lavarse|lavar|manos"),
    ("kids.pic.basket", "tidy|tidy up|toys|clean up|laundry", "ترتيب|الألعاب|ألعاب", "aufräumen|spielzeug|wäsche", "ranger|jouets|linge", "recoger|ordenar|juguetes"),
    ("kids.pic.note", "music|practice|practise|piano|song|sing", "موسيقى|أغنية|بيانو|تمرين", "musik|üben|klavier|lied|singen", "musique|chanson|chanter", "música|canción|cantar|practicar"),
    ("kids.pic.pill", "medicine|pill|tablet|vitamins|vitamin", "دواء|الدواء|حبة|فيتامين", "medizin|tablette|medikament|vitamine", "médicament|comprimé|vitamines", "medicina|pastilla|vitaminas"),
    ("kids.pic.ball", "play|sport|football|outside|ball", "لعب|رياضة|كرة", "spielen|fußball|draußen", "jouer|foot|dehors|ballon", "jugar|deporte|fútbol|fuera|pelota"),
    ("kids.pic.sun", "wake up|get up|wake", "استيقاظ|الاستيقاظ", "aufstehen|aufwachen", "se lever|réveil|lever", "levantarse|despertar|despertarse"),
    ("kids.pic.heart", "hug|cuddle|kiss|prayer|pray", "حضن|قبلة|دعاء|صلاة", "kuscheln|umarmung|kuss|gebet", "câlin|bisou|prière", "abrazo|beso|oración"),
    ("kids.ring", "* rings at *|* ring at *|ring * at *", "* يرن الساعة *|* يرن في *", "* klingelt um *", "* sonne à *", "* suena a las *|* suena a la *|* suena a *"),
    ("kids.quiet", "* does not ring|* doesn't ring|* rings no more|stop ringing *", "* لا يرن", "* klingelt nicht|* klingelt nicht mehr", "* ne sonne pas|* ne sonne plus", "* no suena|* ya no suena"),
    ("kids.read", "read it|read it to me|read to me|read it aloud|read aloud", "اقرأ لي|اقرأها|اقرأه", "lies vor|vorlesen|lies es vor|lies mir vor", "lis-moi|lis le moi|lis", "léemelo|léelo|lee"),
    ("kids.later", "later|not yet|not now", "لاحقاً|ليس الآن|بعدين", "später|noch nicht|jetzt nicht", "plus tard|pas encore|pas maintenant", "luego|más tarde|todavía no|ahora no"),
    ("mayi.offer", "* may ask me|* can ask me|let * ask me", "يمكن ل* أن يسألني|يمكن ل* أن تسألني|دع * يسألني|دع * تسألني|اسمح ل* أن يسألني|اسمح ل* أن تسألني", "* darf mich fragen|* kann mich fragen|lass * mich fragen", "* peut me demander|laisse * me demander", "* puede preguntarme|* me puede preguntar|deja que * me pregunte"),
    ("mayi.ask.who", "ask * whether i may *|ask * if i may *|ask * whether i can *|ask * if i can *", "اسأل * هل يمكنني *|اسأل * إن كان يمكنني *|اسأل * هل أستطيع *", "frag * ob ich * darf|frage * ob ich * darf|frag * ob ich * kann", "demande à * si je peux *", "pregunta a * si puedo *|pregúntale a * si puedo *"),
    ("mayi.ask", "may i *|am i allowed to *", "هل يمكنني *|هل أستطيع *|ممكن *", "darf ich *", "est-ce que je peux *|puis-je *", "puedo *|me dejas *"),
    ("mayi.yes", "yes|ok|okay|sure|yes you may|you may", "نعم|أجل|موافق|طيب", "ja|ok|okay|ja du darfst|du darfst|in ordnung", "oui|d'accord|ok|oui tu peux|tu peux", "sí|vale|ok|sí puedes|puedes|de acuerdo"),
    ("mayi.no", "no|not now|not today|no not now", "لا|ليس الآن|ليس اليوم", "nein|jetzt nicht|heute nicht|nein jetzt nicht", "non|pas maintenant|pas aujourd'hui", "no|ahora no|hoy no"),
    ("mayi.talk", "let's talk|lets talk|let's talk about it|lets talk about it|come and talk to me", "لنتحدث|لنتحدث عن ذلك|تعال نتحدث", "lass uns reden|lass uns darüber reden|wir reden|komm zu mir", "parlons-en|on en parle|viens me voir", "hablemos|hablemos de eso|lo hablamos|ven a verme"),
    ("mayi.tell", "tell|say|answer|to", "قل|أخبر|أجب", "sag|sage|antworte", "dis à|dis|réponds à|réponds", "dile a|dile|di a|di|responde a|responde"),
    ("doing.turns", "* in turns with *|* by turns with *|take turns * with *|we take turns * with *|* taking turns with *", "* بالدور مع *|* بالتناوب مع *", "* abwechselnd mit *|* im wechsel mit *|* reihum mit *", "* à tour de rôle avec *|* chacun son tour avec *|* tour à tour avec *", "* por turnos con *|* turnándonos con *"),
    ("doing.each", "* together with *", "* معاً مع *|* سوياً مع *|* مع بعض مع *", "* zusammen mit *|* gemeinsam mit *", "* ensemble avec *|* avec * ensemble", "* junto con *|* juntos con *|* juntas con *|* junto a *"),
    ("doing.who", "whose turn is it|whose turn is it today|whose turn|who is next|who has it today", "دور من|دور من اليوم|من التالي|على من الدور", "wer ist dran|wer ist heute dran|wer ist an der reihe", "c'est à qui|c'est le tour de qui|à qui le tour|qui est le suivant", "a quién le toca|a quién le toca hoy|de quién es el turno"),
    ("doing.who.what", "whose turn is it to *|whose turn is *|who has * today|who does * today|who is next for *|who * today", "دور من في *|من عليه * اليوم|من * اليوم", "wer ist mit * dran|wer ist dran mit *|wer ist heute mit * dran|wer * heute", "c'est à qui de *|à qui le tour de *|qui * aujourd'hui", "a quién le toca *|quién * hoy"),
    ("doing.ill.me", "i am ill|i'm ill|i am sick|i'm sick|i am ill today|i'm ill today|i am sick today|i'm sick today|i am not well|i can't today|i cannot today", "أنا مريض|أنا مريضة|أنا مريض اليوم|أنا مريضة اليوم|لا أستطيع اليوم", "ich bin krank|ich bin heute krank|ich kann heute nicht", "je suis malade|je suis malade aujourd'hui|je ne peux pas aujourd'hui", "estoy enfermo|estoy enferma|estoy malo|estoy mala|hoy no puedo"),
    ("doing.back.me", "i am back|i'm back|i am well again|i'm well again|i am better|i'm better", "عدت|رجعت|تعافيت|أنا بخير الآن", "ich bin wieder da|ich bin zurück|ich bin wieder gesund", "je suis de retour|je suis guéri|je suis guérie|je vais mieux", "he vuelto|estoy de vuelta|ya estoy bien|ya estoy mejor"),
    ("doing.away.me", "i am away until *|i'm away until *|i am away till *|i'm away till *|i am not here until *|i am travelling until *|i am traveling until *", "أنا مسافر حتى *|أنا مسافرة حتى *|أنا غائب حتى *|أنا غائبة حتى *", "ich bin bis * weg|ich bin bis * nicht da|ich bin bis * verreist", "je suis absent jusqu'à *|je suis absente jusqu'à *|je ne suis pas là jusqu'à *", "estoy fuera hasta *|no estoy hasta *|estoy de viaje hasta *"),
    ("doing.away", "* is away until *|* is away till *|* is not here until *|* is travelling until *|* is traveling until *", "* مسافر حتى *|* مسافرة حتى *|* غائب حتى *|* غائبة حتى *", "* ist bis * weg|* ist bis * nicht da|* ist bis * verreist", "* est absent jusqu'à *|* est absente jusqu'à *|* n'est pas là jusqu'à *", "* está fuera hasta *|* no está hasta *|* está de viaje hasta *"),
    ("doing.ill", "* is ill|* is sick|* is ill today|* is sick today|* can't today|* cannot today|* is not well", "* مريض|* مريضة|* مريض اليوم|* مريضة اليوم|* لا يستطيع اليوم|* لا تستطيع اليوم", "* ist krank|* ist heute krank|* kann heute nicht", "* est malade|* est malade aujourd'hui|* ne peut pas aujourd'hui", "* está enfermo|* está enferma|* está malo|* está mala|* hoy no puede|* no puede hoy"),
    ("doing.back", "* is back|* is well again|* is better|* is here again", "* عاد|* عادت|* رجع|* رجعت|* تعافى|* تعافت", "* ist wieder da|* ist zurück|* ist wieder gesund", "* est de retour|* est guéri|* est guérie|* va mieux", "* ha vuelto|* está de vuelta|* ya está bien|* está mejor"),
    ("doing.did", "i did *|i have done *|we did *|* is done|* done", "فعلت *|أنجزت *|* تم", "ich habe * gemacht|ich habe * erledigt|* ist erledigt|* erledigt|* ist gemacht", "j'ai fait *|* est fait|* c'est fait", "hice *|he hecho *|* está hecho|* hecho"),
    ("doing.i", "i|we", "أنا|نحن", "ich|wir", "je|nous|on", "yo|nosotros|nosotras"),
    ("doing.did.who", "* did *|* has done *", "* فعل *|* فعلت *|* أنجز *|* أنجزت *", "* hat * gemacht|* hat * erledigt|* hat * getan", "* a fait *", "* hizo *|* ha hecho *"),
]
ROWS += FAMILY


# Money at home: what was spent, a plan for the month, what is saved toward (core/money.blood).
MONEY = [
    ("money.book", "budget|a budget|my budget|the budget|a household budget|household budget|our budget|a family budget|track my spending|track spending|keep track of my spending|keep track of my money|my spending|spending|a spending tracker|spending tracker|an expense tracker|expense tracker|a money book|money book|my money|household money|where does my money go|a budget planner|budget planner|monthly budget|a monthly budget|my monthly budget|my expenses|expenses|money",
     "ميزانية|ميزانيتي|الميزانية|ميزانية البيت|ميزانية المنزل|ميزانية العائلة|مصاريفي|مصروفي|المصاريف|تتبع مصاريفي|دفتر المصاريف|فلوسي|أموالي",
     "budget|mein budget|das budget|haushaltsbudget|ein haushaltsbudget|haushaltsbuch|ein haushaltsbuch|mein haushaltsbuch|meine ausgaben|ausgaben|ausgaben verfolgen|meine ausgaben verfolgen|mein geld|monatsbudget|ein monatsbudget",
     "budget|un budget|mon budget|le budget|budget du foyer|un budget du foyer|budget familial|mes dépenses|dépenses|suivre mes dépenses|suivi des dépenses|mon argent|carnet de dépenses|budget mensuel|un budget mensuel",
     "presupuesto|un presupuesto|mi presupuesto|el presupuesto|presupuesto familiar|un presupuesto familiar|presupuesto del hogar|mis gastos|gastos|controlar mis gastos|seguir mis gastos|mi dinero|libro de gastos|presupuesto mensual|un presupuesto mensual"),
    ("money.spent.ask", "what did i spend|what i spent|what have i spent|how much have i spent|how much did i spend|how much i spent|spending this month|my spending this month|what did i spend this month|what i spent this month|how much have i spent this month|how much did i spend this month|what have i spent this month|this month's spending|money spent this month|what did i spend this week|how much have i spent this week|how much did i spend this week|what i spent this week|spending this week",
     "كم صرفت|ماذا صرفت|كم صرفت هذا الشهر|ماذا صرفت هذا الشهر|مصاريف هذا الشهر|مصاريفي هذا الشهر|كم صرفت هذا الأسبوع|كم أنفقت|كم أنفقت هذا الشهر",
     "was habe ich ausgegeben|wie viel habe ich ausgegeben|was habe ich diesen monat ausgegeben|wie viel habe ich diesen monat ausgegeben|ausgaben diesen monat|meine ausgaben diesen monat|wie viel habe ich diese woche ausgegeben|was habe ich diese woche ausgegeben",
     "qu'est-ce que j'ai dépensé|combien j'ai dépensé|combien ai-je dépensé|combien j'ai dépensé ce mois-ci|combien ai-je dépensé ce mois-ci|qu'est-ce que j'ai dépensé ce mois-ci|dépenses ce mois-ci|mes dépenses ce mois-ci|combien j'ai dépensé cette semaine|combien ai-je dépensé cette semaine",
     "cuánto he gastado|qué he gastado|cuánto gasté|cuánto he gastado este mes|qué he gastado este mes|cuánto gasté este mes|gastos de este mes|mis gastos de este mes|cuánto he gastado esta semana|cuánto gasté esta semana"),
    ("money.spent.on", "how much did i spend on *|how much have i spent on *|what did i spend on *|what have i spent on *|how much on *|how much did i spend for *|how much have i spent on * this month|how much did i spend on * this month",
     "كم صرفت على *|كم أنفقت على *|كم صرفت على * هذا الشهر",
     "wie viel habe ich für * ausgegeben|was habe ich für * ausgegeben|wie viel habe ich diesen monat für * ausgegeben",
     "combien j'ai dépensé pour *|combien ai-je dépensé pour *|combien j'ai dépensé en *|combien ai-je dépensé en *",
     "cuánto he gastado en *|cuánto gasté en *|qué he gastado en *"),
    ("money.left", "how much is left|how much money is left|how much is left of my budget|how much is left of the budget|how much money is left this month|how much is left this month|what's left|what is left of my budget|what's left of my budget|what is left this month|how much can i still spend|how much can i spend|money left|how much do i have left|how much have i got left|how much is left in my budget|am i over budget|am i over my budget",
     "كم بقي|كم بقي من الميزانية|كم بقي من ميزانيتي|كم بقي هذا الشهر|كم بقي لي|كم أستطيع أن أصرف|كم يمكنني أن أصرف",
     "wie viel ist übrig|wie viel ist noch übrig|wie viel bleibt|wie viel bleibt mir|was ist vom budget übrig|wie viel ist vom budget übrig|wie viel kann ich noch ausgeben|wie viel geld ist übrig|wie viel geld bleibt diesen monat",
     "combien il reste|combien reste-t-il|combien me reste-t-il|combien il me reste|que reste-t-il du budget|combien reste-t-il du budget|combien puis-je encore dépenser|combien il reste ce mois-ci",
     "cuánto queda|cuánto me queda|cuánto queda del presupuesto|cuánto me queda del presupuesto|cuánto puedo gastar todavía|cuánto queda este mes|cuánto me queda este mes"),
    ("money.saved", "how much have i saved|how much did i save|what have i saved|my savings|how are my savings|how much is saved|show my savings|savings",
     "كم وفرت|كم ادخرت|مدخراتي|توفيري", "wie viel habe ich gespart|was habe ich gespart|meine ersparnisse|mein erspartes|ersparnisse",
     "combien j'ai économisé|combien ai-je économisé|mes économies|économies", "cuánto he ahorrado|cuánto ahorré|mis ahorros|ahorros"),
    ("money.goal", "save * for *|i want to save * for *|i'd like to save * for *|i need to save * for *|saving * for *|put aside * for *|set aside * for *|a savings goal of * for *|savings goal of * for *|save up * for *|i'm saving * for *|i am saving * for *",
     "أريد أن أوفر * ل*|وفر * ل*|أدخر * ل*|أريد أن أدخر * ل*|ادخار * ل*",
     "spare * für *|ich will * für * sparen|ich möchte * für * sparen|* für * sparen|ich spare * für *|leg * für * zurück",
     "économiser * pour *|je veux économiser * pour *|mettre de côté * pour *|épargner * pour *|je veux épargner * pour *",
     "ahorrar * para *|quiero ahorrar * para *|ahorra * para *|guardar * para *|apartar * para *"),
    ("money.goal.new", "a savings goal|savings goal|a saving goal|a savings plan|savings plan|a savings jar|savings jar|start saving|i want to save money|i want to save|save money|help me save|help me save money",
     "هدف ادخار|خطة ادخار|أريد أن أوفر|أريد أن أدخر|ساعدني على الادخار",
     "ein sparziel|sparziel|ein sparplan|sparplan|ich will sparen|ich möchte sparen|geld sparen|hilf mir sparen",
     "un objectif d'épargne|objectif d'épargne|un plan d'épargne|je veux économiser|économiser de l'argent|aide-moi à économiser",
     "una meta de ahorro|meta de ahorro|un plan de ahorro|quiero ahorrar|ahorrar dinero|ayúdame a ahorrar"),
    ("money.into", "put * into *|put * in *|put * towards *|put * toward *|add * to *|saved * for *|i saved * for *|saved * towards *|i saved * towards *|* more for *|* into *|* towards *",
     "ضع * في *|أضف * إلى *|وفرت * ل*|ادخرت * ل*",
     "leg * in *|lege * in *|* in *|ich habe * für * gespart|* für * gespart|füge * zu * hinzu",
     "mets * dans *|ajoute * à *|ajoute * pour *|j'ai économisé * pour *|* de plus pour *",
     "pon * en *|añade * a *|he ahorrado * para *|ahorré * para *|* más para *"),
    ("money.plan", "a budget of * a month|a budget of * per month|a budget of * for *|a budget of *|budget of *|my budget is * a month|my budget is * per month|my budget is *|budget * a month|a monthly budget of *|monthly budget of *|plan * a month|i can spend * a month|i want to spend * a month|spend at most * a month|a plan of * a month|set my budget to *|set the budget to *|my budget for the month is *|the budget is *",
     "ميزانية * في الشهر|ميزانيتي * في الشهر|ميزانيتي *|ميزانية *|ميزانية شهرية *|أصرف * في الشهر",
     "ein budget von * im monat|ein budget von *|budget von *|mein budget ist * im monat|mein budget ist *|mein budget beträgt *|* im monat budget|monatsbudget *|ein monatsbudget von *|ich kann * im monat ausgeben",
     "un budget de * par mois|un budget de *|budget de *|mon budget est de * par mois|mon budget est de *|mon budget est *|budget mensuel de *|je peux dépenser * par mois",
     "un presupuesto de * al mes|un presupuesto de *|presupuesto de *|mi presupuesto es de * al mes|mi presupuesto es de *|mi presupuesto es *|presupuesto mensual de *|puedo gastar * al mes"),
    # Words around what was spent: "spent 40 on fuel yesterday".
    ("money.verb", "spent|spend|paid|bought|gave|i spent|i paid|i bought|cost me|costs me|i spend",
     "صرفت|دفعت|اشتريت|أنفقت|انفقت", "ausgegeben|bezahlt|gezahlt|gekauft", "dépensé|payé|acheté|j'ai dépensé|j'ai payé|j'ai acheté", "gasté|gastado|pagué|pagado|compré|comprado|he gastado|he pagado"),
    ("money.for", "for|on", "على|ل|في", "für|fürs|für den|für die|für das", "pour|en|de", "en|para|por"),
    ("money.filler", "i|i've|ive|have|just|spent|spend|paid|bought|gave|for|on|the|a|an|some|my|add|put|today|this|morning|evening|euro|euros|eur|dollar|dollars|usd|pound|pounds|gbp|bucks|quid|cents|of|worth|it|was|cost|me|costs|in|at",
     "صرفت|دفعت|اشتريت|أنفقت|انفقت|على|في|اليوم|يورو|دولار|جنيه|ريال|درهم|دراهم|دينار|ليرة|من",
     "ich|habe|hab|heute|für|fürs|den|die|das|der|ein|eine|einen|euro|eur|dollar|pfund|ausgegeben|bezahlt|gezahlt|gekauft|auf|im|am",
     "j'ai|je|ai|aujourd'hui|pour|en|le|la|les|l'|un|une|du|de|des|euro|euros|eur|dollar|dollars|livre|livres|dépensé|payé|acheté|ce|matin|soir",
     "he|hoy|en|para|por|el|la|los|las|un|una|de|del|euro|euros|eur|dólar|dólares|libra|libras|gastado|gasté|pagado|pagué|comprado|compré|esta|tarde"),
    ("money.today", "today|so far today", "اليوم", "heute", "aujourd'hui", "hoy"),
    ("money.yesterday", "yesterday|last night|yesterday evening|yesterday morning", "أمس|امس|البارحة|مبارح", "gestern|gestern abend", "hier|hier soir", "ayer|anoche"),
    ("money.before", "the day before yesterday|day before yesterday", "أول أمس|أول امس|اول امس", "vorgestern", "avant-hier", "anteayer|antier"),
    # What shows a sentence about money is somebody else's: a reminder, a split bill, a time.
    ("money.not", "every|remind|reminder|tomorrow|next|split|between|each|tip|owe|owes|timer|minutes|minute|hours|hour|seconds|km|kg|miles|people|persons|price|prices|costs|alarm|later|until|calendar|list|weeks|days|years|times|percent|%|convert|exchange|were|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tonight",
     "الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت|الأحد|كل|ذكرني|غدا|بكرة|قسم|بين|دقيقة|دقائق|ساعة|ساعات|كيلو|أشخاص|سعر|منبه|كنا|حول",
     "montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|jeden|jede|jedes|erinnere|morgen|nächste|teile|waren|zwischen|pro|trinkgeld|schulde|minuten|stunden|personen|preis|wecker|bis",
     "lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|chaque|tous|rappelle|demain|prochain|partage|entre|pourboire|dois|minutes|heures|personnes|prix|réveil|étions|convertis|jusqu'à",
     "lunes|martes|miércoles|jueves|viernes|sábado|domingo|cada|todos|recuérdame|mañana|próximo|divide|entre|propina|debo|minutos|horas|personas|precio|alarma|éramos|convierte|hasta"),
]
ROWS += MONEY


# What "it", "that one", "the first one", "again" and "actually 15" mean: what was just made, shown or asked (core/meant.blood).
MEANT = [
    ("meant.it", "it|that|this|that one|this one|the one|yes that one|this one here|that one there|that thing|this thing",
     "هذا|هذه|ذلك|تلك|هذا هنا|هذه هنا|هذا الشيء", "das|dies|dieses|diesen|dieser|der da|die da|das da|den da|das hier|dieses hier",
     "ça|cela|ceci|celui-ci|celle-ci|celui-là|celle-là|ce truc", "eso|esto|ese|esa|este|esta|ése|ésa|éste|ésta|ese de ahí"),
    ("meant.nth.1", "the first one|the first|first one|first|number one|number 1|the 1st|option one|option 1",
     "الأول|الأولى|رقم واحد|رقم 1|الخيار الأول", "der erste|die erste|das erste|den ersten|erste|erstes|nummer eins|nummer 1",
     "le premier|la première|premier|première|numéro un|numéro 1", "el primero|la primera|primero|primera|número uno|número 1"),
    ("meant.nth.2", "the second one|the second|second one|second|number two|number 2|the 2nd|option two|option 2",
     "الثاني|الثانية|رقم اثنين|رقم 2|الخيار الثاني", "der zweite|die zweite|das zweite|den zweiten|zweite|zweites|nummer zwei|nummer 2",
     "le deuxième|la deuxième|deuxième|le second|la seconde|numéro deux|numéro 2", "el segundo|la segunda|segundo|segunda|número dos|número 2"),
    ("meant.nth.3", "the third one|the third|third one|third|number three|number 3|the 3rd|option three|option 3",
     "الثالث|الثالثة|رقم ثلاثة|رقم 3", "der dritte|die dritte|das dritte|den dritten|dritte|drittes|nummer drei|nummer 3",
     "le troisième|la troisième|troisième|numéro trois|numéro 3", "el tercero|la tercera|tercero|tercera|número tres|número 3"),
    ("meant.nth.4", "the fourth one|the fourth|fourth one|fourth|number four|number 4|the 4th",
     "الرابع|الرابعة|رقم أربعة|رقم 4", "der vierte|die vierte|das vierte|den vierten|vierte|viertes|nummer vier|nummer 4",
     "le quatrième|la quatrième|quatrième|numéro quatre|numéro 4", "el cuarto|la cuarta|cuarto|cuarta|número cuatro|número 4"),
    ("meant.nth.last", "the last one|the last|last one|the other one|the other",
     "الأخير|الأخيرة|الآخر|الأخرى", "der letzte|die letzte|das letzte|den letzten|letzte|letztes|der andere|die andere|das andere",
     "le dernier|la dernière|dernier|dernière|l'autre", "el último|la última|último|última|el otro|la otra"),
    ("meant.again", "again|do it again|do that again|once more|one more time|same again|the same again|the same thing again|same thing again|do the same again",
     "مرة أخرى|مرة ثانية|كررها|أعد ذلك|نفس الشيء مرة أخرى|من جديد", "nochmal|noch mal|noch einmal|nochmals|das gleiche nochmal|dasselbe nochmal|mach das nochmal|mach es nochmal",
     "encore une fois|encore|recommence|refais-le|refais ça|refais|la même chose|pareil", "otra vez|de nuevo|una vez más|hazlo otra vez|hazlo de nuevo|lo mismo otra vez|lo mismo"),
    # What Heme said, said once more: nothing is done again. "Repeat that" after a timer is no second timer.
    ("said.again", "say that again|what did you just say|what did you say just now|sorry what did you say|say it again|say again|repeat that|repeat it|repeat|repeat please|repeat the answer|what did you say|what was that|pardon|pardon me|sorry what|come again|tell me again|i didn't hear that|i didn't hear you|i didn't catch that|i didn't get that|i missed that",
     "كرر ذلك|كرر ما قلت|أعد ما قلت|ماذا قلت|عيدها|ما سمعت|لم أسمع|لم أفهم ما قلت", "sag das nochmal|sag es nochmal|sag das noch mal|sag es noch mal|sag das noch einmal|wiederhole das|wiederhol das|wiederholen sie das|wiederholen bitte|wie bitte|was hast du gesagt|was haben sie gesagt|ich habe das nicht verstanden",
     "répète ça|répète|répète s'il te plaît|répétez|répétez s'il vous plaît|redis-le|redis ça|qu'est-ce que tu as dit|qu'avez-vous dit|pardon|comment|tu peux répéter|vous pouvez répéter", "repite eso|repítelo|repite|repita|repítalo|dilo otra vez|dilo de nuevo|qué dijiste|qué ha dicho|cómo dice|perdón|puedes repetir|puede repetir"),
    # A day of the person's own asked about: "when is my birthday".
    ("when.mine", "when is my *|when's my *|whens my *|what day is my *|when do i have my *|when have i got my *|when is our *|when's our *",
     "متى *|امتى *|إمتى *", "wann ist mein *|wann ist meine *|wann habe ich mein *|wann habe ich meinen *|wann habe ich meine *|wann hab ich *",
     "quand est mon *|quand est ma *|c'est quand mon *|c'est quand ma *|quand est-ce que j'ai mon *|quand est-ce que j'ai ma *|quand a lieu mon *|quand a lieu ma *",
     "cuándo es mi *|cuándo tengo mi *|cuándo tengo el *|cuándo tengo la *|cuándo es nuestro *|cuándo es nuestra *"),
    # What was written last: in the notes, on a page, or the line before.
    ("said.wrote", "what did i write|what did i write down|what have i written|what was i writing|what did i type|what did i just write|what did i just type|show me what i wrote|read what i wrote|read me what i wrote|what did i note|what did i write last",
     "ماذا كتبت|ما الذي كتبته|ماذا كتبت آخر مرة|اقرأ ما كتبت", "was habe ich geschrieben|was hab ich geschrieben|was habe ich notiert|was habe ich zuletzt geschrieben|lies vor was ich geschrieben habe",
     "qu'est-ce que j'ai écrit|qu'ai-je écrit|j'ai écrit quoi|qu'est-ce que j'ai noté|lis ce que j'ai écrit", "qué escribí|qué he escrito|qué anoté|lee lo que escribí"),
    # The new time first and the old one after it: "at 10 instead of 9", "um 10 statt um 9".
    ("meant.rather", "* instead of *|* rather than *|make it * instead of *|move it to * instead of *",
     "* بدل *|* بدلا من *|* بدلا عن *|* بدل من *",
     "* statt *|* anstatt *|* statt um *|lieber * statt *|lieber * als *",
     "* au lieu de *|* plutôt que *|* au lieu d'*",
     "* en vez de *|* en lugar de *|* y no *"),
    # The time just said, moved by a length: "an hour later", "eine halbe Stunde früher".
    ("meant.later", "* later|make it * later|move it * later|push it * later|put it * later|push it back *|push it back by *|delay it by *|delay it *",
     "أخره *|أخرها *|اجعله * لاحقا|اجعلها * لاحقا|* لاحقا",
     "* später|mach es * später|mach * später|verschieb es um * nach hinten|um * später|* nach hinten",
     "* plus tard|mets-le * plus tard|mets-la * plus tard|décale-le de *|décale-la de *|décale de *|repousse-le de *|repousse-la de *|repousse de *",
     "* más tarde|ponlo * más tarde|ponla * más tarde|retrásalo *|retrásala *|atrásalo *|atrásala *"),
    ("meant.earlier", "* earlier|make it * earlier|move it * earlier|put it * earlier|bring it forward *|bring it forward by *",
     "قدمه *|قدمها *|اجعله * أبكر|اجعلها * أبكر|* أبكر",
     "* früher|mach es * früher|mach * früher|verschieb es um * nach vorne|um * früher|* nach vorne",
     "* plus tôt|mets-le * plus tôt|mets-la * plus tôt|avance-le de *|avance-la de *|avance de *",
     "* más temprano|* antes|ponlo * antes|ponla * antes|adelántalo *|adelántala *"),
    # A correction of what was just made or said: only a new time, length or day, and only of a thing that has one.
    ("meant.instead", "actually *|actually make it *|actually make that *|no make that *|actually at *|actually for *|no *|no make it *|no at *|no for *|make it *|make that *|* instead|rather *|i meant *|i mean *|sorry *|sorry i meant *|oops *|wait *|no wait *|not * but *",
     "بل *|لا *|لا بل *|أقصد *|قصدي *|اجعله *|اجعلها *|* بدلا من ذلك|* بدل ذلك|عفوا *",
     "eigentlich *|nein *|nein lieber *|lieber *|doch *|doch lieber *|ich meinte *|ich meine *|mach * daraus|besser *|* stattdessen|sorry *|entschuldigung *|warte *|nicht * sondern *",
     "en fait *|non *|non plutôt *|plutôt *|finalement *|je voulais dire *|je veux dire *|* plutôt|* à la place|pardon *|attends *|pas * mais *",
     "en realidad *|no *|no mejor *|mejor *|quise decir *|quiero decir *|* mejor|* en su lugar|perdón *|espera *|no * sino *"),
    # "Mets 15 minutes", "mach 15 Minuten", "pon las 6": a new length or time for what was just made, said with a verb
    # that also puts things on a list. Only a time or a length counts (core/meant.blood).
    ("meant.set", "set it to *|set it for *|set that to *|put it on *|put it to *",
     "خليه *|خليها *|خله *|خلها *|غيره إلى *|غيرها إلى *|غيره ل*|غيرها ل*",
     "mach * draus|mach * daraus|mache * daraus|mach *|mache *|mach es *|mach ihn *|mach sie *|mache es *|mache ihn *|mache sie *|stell es auf *|stell ihn auf *|stell sie auf *|stelle es auf *|stelle ihn auf *|stelle sie auf *|ändere es auf *|ändere ihn auf *|ändere sie auf *",
     "mets *|mets-le *|mets-la *|mets-le à *|mets-la à *|mettez *|mettez-le *|mettez-la *|mettez-le à *|mettez-la à *|fais-en *|faites-en *|change-le à *|change-la à *",
     "pon *|ponlo *|ponla *|ponlo a *|ponla a *|ponlo en *|ponla en *|ponga *|póngalo *|póngala *|póngalo a *|póngala a *|hazlo de *|hazla de *|cámbialo a *|cámbiala a *|déjalo en *|déjala en *"),
    # The thing that was meant, and the one that was taken instead: "the list, not the clock".
    ("meant.not", "* not *|* not the *|i meant * not *|i mean * not *|no * not *|not * but *",
     "* وليس *|* مش *|* لا *|ليس * بل *|أقصد * وليس *",
     "* nicht *|* nicht die *|* nicht den *|* nicht das *|nicht * sondern *|ich meinte * nicht *|ich meine * nicht *",
     "* pas *|* pas le *|* pas la *|* et pas *|* non pas *|pas * mais *|je voulais dire * pas *",
     "* no *|* no el *|* no la *|no * sino *|quise decir * no *"),
    # The calendar's entry that was said last, as "it".
    ("cal.it.move", "change it to *|move it to *|put it at *|put it on *|put it to *|set it to *|set it for *|push it to *|push it back to *|move that to *|change that to *|make it at *|make it on *|it is at *|it's at *|it is on *|it's on *|it is now at *|it is now on *|it moved to *",
     "انقله إلى *|انقلها إلى *|غيره إلى *|غيرها إلى *|أجله إلى *|أجلها إلى *|اجعله يوم *|اجعلها يوم *|اجعله الساعة *|اجعلها الساعة *",
     "verschieb es auf *|verschiebe es auf *|verschieb ihn auf *|verschiebe ihn auf *|verleg es auf *|verlege es auf *|leg es auf *|lege es auf *|ändere es auf *|änder es auf *|mach es am *|mach es um *|es ist um *|es ist am *|es ist jetzt um *|es ist jetzt am *",
     "déplace-le à *|déplace-le au *|déplace-la à *|déplace-la au *|mets-le à *|mets-le au *|mets-la à *|mets-la au *|change-le pour *|change-la pour *|décale-le à *|décale-le au *|décale-la à *|décale-la au *|c'est à *|c'est le *",
     "muévelo a *|muévelo al *|muévela a *|muévela al *|cámbialo a *|cámbialo al *|cámbiala a *|cámbiala al *|ponlo a las *|ponla a las *|ponlo el *|ponla el *|pásalo al *|pásala al *|pásalo a las *|pásala a las *"),
    ("cal.it.cancel", "cancel it|cancel that|delete it|delete that|remove it|take it out|take that out|scrap it|it is cancelled|it's cancelled|it is canceled|it's canceled|it's off|it is off",
     "ألغه|ألغها|ألغ ذلك|احذفه|احذفها|احذف ذلك", "sag es ab|sage es ab|sag ihn ab|sage ihn ab|lösch es|lösche es|lösch ihn|lösche ihn|streich es|streiche es|es fällt aus|er fällt aus",
     "annule-le|annule-la|annule ça|supprime-le|supprime-la|supprime ça|c'est annulé", "cancélalo|cancélala|cancela eso|bórralo|bórrala|borra eso|se cancela"),
    # Another name for something that is there: which one, and what it is called now.
    ("rename", "rename * to *|rename * as *|rename * into *|change the name of * to *|change the name of * into *|change * name to *|give * the name *|* should be called *|call * * instead|name * * instead|let * be called *",
     "غير اسم * إلى *|غير اسم * ل*|أعد تسمية * إلى *|سم * باسم *|سمه *|سمها *",
     "benenne * in * um|benenn * in * um|benenne * um in *|ändere den namen von * in *|ändere den namen von * auf *|* soll * heißen|nenne * lieber *|nenn * lieber *",
     "renomme * en *|renommer * en *|renomme * pour *|change le nom de * en *|change le nom de * pour *|appelle * plutôt *|* doit s'appeler *",
     "renombra * a *|renombra * como *|renombrar * a *|cambia el nombre de * a *|cambia el nombre de * por *|llama a * mejor *|* debe llamarse *"),
]
ROWS += MEANT


def table():
    lines = []
    for row in ROWS:
        assert len(row) == 6, row[0]
        cells = []
        for cell in row[1:]:
            ways = []
            for w in fold(cell).split("|"):
                w = " ".join(words(w))
                assert w and ";" not in w and '"' not in w and "$" not in w and "\\" not in w, (row[0], w)
                if w not in ways: ways.append(w)
            cells.append("|".join(ways))
        lines.append(row[0] + ";" + ";".join(cells))
    keys = [r[0] for r in ROWS]
    assert len(keys) == len(set(keys)), sorted(k for k in keys if keys.count(k) > 1)
    return "\n".join(lines)


def places(all):
    """Where the ways of each row stand in the table, in bytes. Rows are asked for hundreds of times for every letter
    that is typed, and looking the whole table through for each was most of what a letter cost."""
    out, at = [], 0
    for line in all.split("\n"):
        key, long = line.split(";", 1)[0], len(line.encode())
        out.append(f'        "{key}" => ({at + len(key.encode()) + 1}, {at + long})\n')
        at += long + 1
    return ("/// From where to where the ways of a row stand in the table; the same place twice when there is no such row.\n"
            "fn said_place_of(key: str) -> (u64, u64) {\n    match key {\n" + "".join(out) + "        _ => (0, 0)\n    }\n}\n")


if __name__ == "__main__":
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "core", "said_table.blood")
    text = ("/// Written by tools/said.py from rows as people write them: change the sentences there, not here.\n"
            "/// A row is one thing somebody can mean, then the ways to say it in each language of `WORDS_TONGUES`.\n"
            "namespace heme\n\n" + f'const SAID_WAYS: str = "{table()}"\n\n' + places(table()))
    same = os.path.exists(path) and open(path, encoding="utf-8").read() == text
    if "--check" in sys.argv:
        if not same: sys.exit("core/said_table.blood is not as tools/said.py writes it")
    elif not same: open(path, "w", encoding="utf-8").write(text)
    print("ok" if same else "wrote core/said_table.blood")
