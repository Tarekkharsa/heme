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
    ("help", "help|help me|i need help|what can you do|what can you do for me|what do you do|what can i do|what can i do here|what can i say|what can i ask|what can i type|how does this work|how does it work|how do i use this|how do i use it|how do i start|hlep|hepl|hekp|helpp|heelp|i am lost|i'm lost|i'm stuck|i am stuck|i don't know what to do|i don't understand|i do not understand|i don't understand this|i don't get it|what is this|what do i do|what do i do now|what now|what",
     "مساعدة|ساعدني|ماذا تستطيع أن تفعل|ماذا يمكنك أن تفعل|كيف يعمل هذا|لا أفهم|لم أفهم|ماذا أفعل|ماذا أقول|ما هذا",
     "hilfe|hilf mir|ich brauche hilfe|was kannst du|was kannst du tun|was kannst du machen|was kann ich tun|was kann ich sagen|was kann ich hier machen|wie geht das|wie funktioniert das|ich verstehe das nicht|ich verstehe nicht|ich verstehe es nicht|ich weiß nicht weiter|was ist das|was nun|was jetzt",
     "aide|aide-moi|aidez-moi|à l'aide|j'ai besoin d'aide|que peux-tu faire|que pouvez-vous faire|qu'est-ce que tu peux faire|que puis-je dire|que puis-je faire|comment ça marche|je ne comprends pas|je comprends pas|je suis perdu|je suis perdue|c'est quoi",
     "ayuda|ayúdame|necesito ayuda|qué puedes hacer|qué puede hacer|qué puedo hacer|qué puedo decir|cómo funciona|cómo funciona esto|no entiendo|no lo entiendo|estoy perdido|estoy perdida|qué es esto"),
    ("undo", "undo|undo that|undo this|undo it|undo the last thing|take that back|take it back|put it back|bring it back|get it back|that was a mistake|that was wrong|i made a mistake|i didn't mean that|i did not mean that|i didn't want that|oops",
     "تراجع|تراجع عن ذلك|كان ذلك خطأ", "rückgängig|rückgängig machen|mach das rückgängig|das war falsch|das war ein fehler", "annuler|annule ça|annule|c'était une erreur", "deshacer|deshaz eso|deshaz|fue un error"),
    ("past", "what happened|what happened today|what happened yesterday|what did i do|what did i do today|what did i do yesterday|what have i done|what changed|what has changed|go back in time|show me what happened|show me yesterday",
     "ماذا حدث|ماذا حدث اليوم", "was ist passiert|was ist heute passiert", "que s'est-il passé|que s'est-il passé aujourd'hui", "qué pasó|qué ha pasado hoy"),
    ("devices", "my devices|show my devices|show me my devices|where are my devices|add a device|add another device|add my phone|add my watch|add my computer|add my tablet|connect a device|connect another device|connect my phone|connect my watch|connect my computer|connect my tablet",
     "أجهزتي|أضف جهازا|أضف هاتفي", "meine geräte|ein gerät hinzufügen|gerät hinzufügen|füge ein gerät hinzu|mein handy hinzufügen", "mes appareils|ajouter un appareil|ajoute un appareil|ajouter mon téléphone", "mis dispositivos|añadir un dispositivo|añade un dispositivo|añadir mi teléfono"),
    ("back", "go back|back|go home|home|go to the start|back to the start|go back to the start|take me back|take me home|get me out of here|close this|how do i go back|how do i get back|how do i get out of this|how do i leave this|how do i close this",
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
    # Paper: a star is the thing to print. The sentences of print.this mean what is on the screen.
    ("print", "print out *|print * out|print me *|make a printout of *|print a copy of *|print *",
     "اطبع لي *|اطبعي *|اطبع *|طباعة *", "druck mir * aus|drucke mir * aus|drucke * aus|druck * aus|drucke *|druck *|* ausdrucken|* drucken",
     "imprime-moi *|imprimez *|imprimer *|imprime *", "imprímeme *|imprima *|imprimir *|imprime *"),
    ("print.this", "print|print it|print this|print that|print it out|print this out|print the screen|print this page|print what i see|printout",
     "اطبع|اطبعي|اطبعه|اطبعها|اطبع هذا|اطبع هذه|اطبع الشاشة|طباعة", "drucken|ausdrucken|drucke|druck|drucke das|druck das|drucke es|drucke das aus|druck das aus|drucke es aus|das drucken|das ausdrucken",
     "imprime|imprimer|imprimez|imprime ça|imprime cela|imprime-le|imprime-la|imprimer ça", "imprime|imprimir|imprima|imprímelo|imprímela|imprime esto|imprime eso|imprimir esto"),
    # Wishes that wait (core/waits.blood). "waits.them" counts only right after they were listed.
    ("waits", "what couldn't you do|what could you not do|what couldn't you do yet|what didn't you manage|what did you not manage|what is waiting|what's waiting|what wishes are waiting|what did i ask that you couldn't do|what you couldn't do",
     "ماذا لم تستطع أن تفعل|ما الذي لم تستطع فعله|ماذا لم تستطع|ما الذي ينتظر|ما لم تستطع فعله", "was konntest du nicht|was konntest du nicht machen|was konntest du nicht tun|was wartet noch|was hast du nicht geschafft",
     "qu'est-ce que tu n'as pas pu faire|qu'est-ce que tu n'as pas pu|qu'est-ce qui attend|ce que tu n'as pas pu faire", "qué no pudiste hacer|qué no has podido hacer|qué está esperando|lo que no pudiste hacer"),
    ("waits.forget", "forget what you couldn't do|forget the wishes|forget those wishes|forget all the wishes|forget the waiting wishes",
     "انس ما لم تستطع فعله|انس الأمنيات|انس كل الأمنيات", "vergiss was du nicht konntest|vergiss die wünsche|vergiss alle wünsche",
     "oublie ce que tu n'as pas pu faire|oublie les souhaits|oublie tous les souhaits", "olvida lo que no pudiste hacer|olvida los deseos|olvida todos los deseos"),
    ("waits.yes", "yes|yes do it|do it|yes please|go ahead|ok do it", "نعم|نعم افعلها|افعلها|نعم من فضلك", "ja|ja mach es|mach es|ja bitte|ja mach", "oui|oui fais-le|fais-le|oui s'il te plaît|vas-y", "sí|sí hazlo|hazlo|sí por favor|adelante"),
    ("waits.no", "no|no forget it|forget it|no thanks|not now", "لا|لا انسها|انسها|لا شكرا|ليس الآن", "nein|nein vergiss es|vergiss es|nein danke|nicht jetzt", "non|non oublie|oublie|non merci|pas maintenant", "no|no olvídalo|olvídalo|no gracias|ahora no"),
    ("waits.them", "forget them|forget them all|forget all of them|forget it all", "انسها|انسها كلها|انسهم", "vergiss sie|vergiss sie alle|alle vergessen", "oublie-les|oublie-les tous|tout oublier", "olvídalos|olvídalos todos|olvidarlos"),
    # Wishes that nothing here can do: one of these words is enough, and what is said is `cannot.` and the key.
    ("not.later", "tomorrow|next week|next month|on monday|on tuesday|on wednesday|on thursday|on friday|on saturday|on sunday", "غدا|الأسبوع القادم|الشهر القادم|يوم الاثنين|يوم الثلاثاء|يوم الأربعاء|يوم الخميس|يوم الجمعة|يوم السبت|يوم الأحد",
     "morgen|nächste woche|nächsten monat|am montag|am dienstag|am mittwoch|am donnerstag|am freitag|am samstag|am sonntag", "demain|la semaine prochaine|le mois prochain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche",
     "mañana|la semana que viene|el mes que viene|el lunes|el martes|el miércoles|el jueves|el viernes|el sábado|el domingo"),
    ("not.call", "call|phone|ring|dial", "اتصل|اتصال|هاتف", "anrufen|anruf|telefonieren|ruf|rufe", "appeler|appelle|téléphoner", "llamar|llama|telefonear"),
    ("not.send", "message|text|email|mail|send|whatsapp", "رسالة|أرسل|ارسل|بريد|واتساب", "nachricht|schick|schicke|sende|senden|mail|e-mail|whatsapp", "message|envoie|envoyer|mail|e-mail|courriel|whatsapp", "mensaje|envía|enviar|manda|correo|whatsapp"),
    ("not.home", "light|lights|lamp|heating|door|tv|television|oven|washing machine", "ضوء|الأضواء|مصباح|تدفئة|باب|تلفاز|تلفزيون|فرن|غسالة", "licht|lichter|lampe|heizung|tür|fernseher|ofen|waschmaschine", "lumière|lumières|lampe|chauffage|porte|télé|télévision|four|machine à laver", "luz|luces|lámpara|calefacción|puerta|tele|televisión|horno|lavadora"),
    ("not.play", "music|song|radio|video|movie|film|sing", "موسيقى|أغنية|راديو|فيديو|فيلم|غن", "musik|lied|radio|video|film|sing", "musique|chanson|radio|vidéo|film|chante", "música|canción|radio|vídeo|película|canta"),
    ("not.buy", "order|book|taxi|ticket|tickets|flight|hotel|pizza|pay", "اطلب|احجز|تاكسي|تذكرة|تذاكر|رحلة|فندق|بيتزا|ادفع", "bestell|bestelle|bestellen|buche|buchen|taxi|ticket|tickets|flug|hotel|pizza|bezahle|bezahlen", "commande|commander|réserve|réserver|taxi|billet|billets|vol|hôtel|pizza|paie|payer", "pide|pedir|reserva|reservar|taxi|billete|billetes|entrada|vuelo|hotel|pizza|paga|pagar"),
    ("not.sum", "plus|minus|divided|multiplied|percent", "زائد|ناقص|مقسوم|مضروب|بالمئة", "geteilt|multipliziert|prozent", "divisé|multiplié|pourcent", "dividido|multiplicado|por ciento"),
    ("not.translate", "translate|translation", "ترجم|ترجمة", "übersetze|übersetzen|übersetzung", "traduis|traduire|traduction", "traduce|traducir|traducción"),
    ("not.print", "print|printer", "اطبع|طباعة|طابعة|طابعتي|الطابعة", "drucke|drucken|drucker|ausdrucken", "imprime|imprimer|imprimante", "imprime|imprimir|impresora"),
    ("not.know", "what's|what is|who|why|joke|story|tell me|how do|how does|how old|how can", "ما هو|ما هي|من هو|لماذا|نكتة|قصة|قل لي|كيف", "was ist|wer|warum|witz|geschichte|erzähl|wie alt|wie kann|wie macht", "qu'est-ce que|qui|pourquoi|blague|histoire|raconte|comment", "qué es|quién|por qué|chiste|cuento|historia|cuéntame|cómo"),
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


if __name__ == "__main__":
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "core", "said_table.blood")
    text = ("/// Written by tools/said.py from rows as people write them: change the sentences there, not here.\n"
            "/// A row is one thing somebody can mean, then the ways to say it in each language of `WORDS_TONGUES`.\n"
            "namespace heme\n\n" + f'const SAID_WAYS: str = "{table()}"\n')
    same = os.path.exists(path) and open(path, encoding="utf-8").read() == text
    if "--check" in sys.argv:
        if not same: sys.exit("core/said_table.blood is not as tools/said.py writes it")
    elif not same: open(path, "w", encoding="utf-8").write(text)
    print("ok" if same else "wrote core/said_table.blood")
