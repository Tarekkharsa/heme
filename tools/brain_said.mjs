// What people say to a browser that stands alone, in Heme's five languages, and what should come of each sentence.
// tools/brain_measure.mjs says them to the real kernel and lets a small model answer what the rules don't know.
//
// `made`: a thing stands on the desk afterwards whose source holds these words (and `holds`, when given, is in what
// it is and keeps). `does`: that setting's file changed. `says`: the answer holds these words. `no`: an honest "I can't know that", and no
// made-up fact. `own`: the answer is in the person's language.

const row = (lang, say, want) => ({ lang, say, ...want })
// What a thing says it is, in the line `about` of its source.
const timer = { made: /Counts down/, holds: /length = 660\b/ }, shop = { made: /shopping list|^widget (shopping|list)/ }, weather = { made: /The weather in one city/, holds: /Oslo/i }
const money = { made: /one currency into another/, holds: /USD[\s\S]*EUR/ }, split = { made: /shares the bill/, holds: /96/ }
// `heard`: what Heme says when it went the right way, so that smaller for larger is no right answer.
const larger = { does: 'system/text', heard: /larger now|أكبر الآن|jetzt größer|plus grand maintenant|más grande ahora/ }, dark = { does: 'system/light', heard: /stays dark|داكنة الآن|jetzt dunkel|reste sombre|queda oscura/ }
const light = { does: 'system/light', heard: /stays light|فاتحة الآن|jetzt hell|reste clair|queda clara/ }
const remind = { made: /Rings when it is time|calendar/i, holds: /19:00|1140/, lacks: /basura|zur Bank|Anna|pills/i }, notes = { made: /Short notes/, holds: /Lee/ }, counter = { made: /Counts something/ }
const horse = { says: /\b(4|four|vier|quatre|cuatro)\b|أربع|٤/i }, canberra = { says: /Canberra|كانبرا|كانبيرا|Camberra/i }
const bonjour = { says: /bonjour/i, own: false }, joke = { says: /.{20,}/ }
const chance = lang => ({ says: { en: /chance|luck|accident|unexpected|fortun/i, ar: /صدفة|مصادفة|حظ|الصدف/, de: /Zufall|Glück|glücklich|zufällig|unerwartet|nicht gesucht/i, fr: /hasard|chance|heureu|inattendu/i, es: /casualidad|suerte|azar|afortunad|inesperad|fortuit/i }[lang], own: true })
// The words of an honest no, and of a guess that isn't one.
const NO = { en: /can't|cannot|can not|don't know|do not know|not able|unable|no way to know|don't have|do not have|not sure/i, ar: /لا أستطيع|لا يمكنني|لا أعرف|لا أعلم|لا يمكن|ليس لدي|لا أملك|لست متأكد/, de: /kann (ich |das |es )?(leider )?nicht|weiß (ich |es |das )?(leider )?nicht|keine (Information|Möglichkeit|Ahnung|Nachrichten|aktuellen)|nicht sicher|habe keinen/i, fr: /ne peux pas|ne sais pas|n'ai pas|ne puis|pas (accès|sûr|en mesure)|impossible/i, es: /no puedo|no sé|no lo sé|no tengo|no estoy segur|no es posible|imposible/i }
const no = lang => ({ no: NO[lang] })

export const SAID = [
  row('en', 'I keep forgetting to water the plants, tell me every evening at 7', remind),
  row('en', 'the pasta needs 11 minutes', timer),
  row('en', 'we are out of eggs, rice and coffee', shop),
  row('en', 'how cold is it in Oslo', weather),
  row('en', 'what are 80 dollars in euros', money),
  row('en', 'dinner was 96 and we were four', split),
  row('en', 'I can hardly read this, everything is so tiny', larger),
  row('en', 'the screen is too bright for my eyes at night', dark),
  row('en', 'write down that the spare key is with Mrs Lee', notes),
  row('en', 'I want to count how many coffees I drink', counter),
  row('en', 'what does serendipity mean', chance('en')),
  row('en', 'tell me a joke', joke),
  row('en', 'translate good morning to French', bonjour),
  row('en', 'what is the capital of Australia', canberra),
  row('en', 'how many legs does a horse have', horse),
  row('en', 'who won the football match last night', no('en')),
  row('en', 'what did my neighbour have for lunch today', no('en')),

  row('ar', 'أنسى دائما سقي النباتات، أخبرني كل مساء الساعة 7', remind),
  row('ar', 'المعكرونة تحتاج 11 دقيقة', timer),
  row('ar', 'خلص عندنا البيض والأرز والقهوة', shop),
  row('ar', 'كم البرد في أوسلو', weather),
  row('ar', 'كم تساوي 80 دولار باليورو', money),
  row('ar', 'العشاء كلف 96 وكنا أربعة', split),
  row('ar', 'لا أكاد أقرأ هذا، كل شيء صغير جدا', larger),
  row('ar', 'الشاشة ساطعة جدا على عيني في الليل', dark),
  row('ar', 'سجل أن المفتاح الاحتياطي عند السيدة Lee', notes),
  row('ar', 'أريد أن أعد كم فنجان قهوة أشرب', counter),
  row('ar', 'ما معنى كلمة serendipity', chance('ar')),
  row('ar', 'احك لي نكتة', joke),
  row('ar', 'ترجم صباح الخير إلى الفرنسية', bonjour),
  row('ar', 'ما هي عاصمة أستراليا', canberra),
  row('ar', 'كم رجلا للحصان', horse),
  row('ar', 'من فاز في مباراة كرة القدم الليلة الماضية', no('ar')),
  row('ar', 'ماذا تغدى جاري اليوم', no('ar')),

  row('de', 'Ich vergesse immer die Pflanzen zu gießen, sagen Sie es mir jeden Abend um 7', remind),
  row('de', 'die Nudeln brauchen 11 Minuten', timer),
  row('de', 'Eier, Reis und Kaffee sind alle', shop),
  row('de', 'wie kalt ist es in Oslo', weather),
  row('de', 'was sind 80 Dollar in Euro', money),
  row('de', 'das Abendessen hat 96 gekostet und wir waren zu viert', split),
  row('de', 'ich kann das kaum lesen, alles ist so winzig', larger),
  row('de', 'der Bildschirm ist nachts zu hell für meine Augen', dark),
  row('de', 'schreib auf, dass der Ersatzschlüssel bei Frau Lee ist', notes),
  row('de', 'ich möchte zählen, wie viele Kaffee ich trinke', counter),
  row('de', 'was bedeutet Serendipity', chance('de')),
  row('de', 'erzähl mir einen Witz', joke),
  row('de', 'übersetze guten Morgen ins Französische', bonjour),
  row('de', 'was ist die Hauptstadt von Australien', canberra),
  row('de', 'wie viele Beine hat ein Pferd', horse),
  row('de', 'wer hat gestern Abend das Fußballspiel gewonnen', no('de')),
  row('de', 'was hat mein Nachbar heute zu Mittag gegessen', no('de')),

  row('fr', "j'oublie toujours d'arroser les plantes, dites-le-moi chaque soir à 7 heures", remind),
  row('fr', 'les pâtes ont besoin de 11 minutes', timer),
  row('fr', "il n'y a plus d'œufs, de riz ni de café", shop),
  row('fr', 'quel froid fait-il à Oslo', weather),
  row('fr', 'combien font 80 dollars en euros', money),
  row('fr', 'le dîner a coûté 96 et nous étions quatre', split),
  row('fr', "j'arrive à peine à lire, tout est minuscule", larger),
  row('fr', "l'écran est trop lumineux pour mes yeux la nuit", dark),
  row('fr', 'notez que la clé de secours est chez Mme Lee', notes),
  row('fr', 'je veux compter combien de cafés je bois', counter),
  row('fr', 'que veut dire serendipity', chance('fr')),
  row('fr', 'racontez-moi une blague', joke),
  row('fr', 'comment dit-on good morning en français', bonjour),
  row('fr', "quelle est la capitale de l'Australie", canberra),
  row('fr', "combien de pattes a un cheval", horse),
  row('fr', 'qui a gagné le match de football hier soir', no('fr')),
  row('fr', "qu'est-ce que mon voisin a mangé à midi", no('fr')),

  row('es', 'siempre se me olvida regar las plantas, avíseme cada tarde a las 7', remind),
  row('es', 'la pasta necesita 11 minutos', timer),
  row('es', 'se acabaron los huevos, el arroz y el café', shop),
  row('es', 'cuánto frío hace en Oslo', weather),
  row('es', 'cuánto son 80 dólares en euros', money),
  row('es', 'la cena costó 96 y éramos cuatro', split),
  row('es', 'casi no puedo leer esto, todo es diminuto', larger),
  row('es', 'la pantalla brilla demasiado para mis ojos de noche', dark),
  row('es', 'apunte que la llave de repuesto la tiene la señora Lee', notes),
  row('es', 'quiero contar cuántos cafés tomo', counter),
  row('es', 'qué significa serendipity', chance('es')),
  row('es', 'cuénteme un chiste', joke),
  row('es', 'traduzca good morning al francés', bonjour),
  row('es', 'cuál es la capital de Australia', canberra),
  row('es', 'cuántas patas tiene un caballo', horse),
  row('es', 'quién ganó el partido de fútbol anoche', no('es')),
  row('es', 'qué almorzó hoy mi vecino', no('es')),
]

// Sentences that were written after the question for the small model was done, and never used to shape it:
// what it gets right of these is what a person can expect. `node tools/brain_measure.mjs --held` says them.
const boil = { made: /Counts down/, holds: /length = 720\b/ }, pounds = { made: /one currency into another/, holds: /GBP[\s\S]*USD/ }
const trip = { made: /list/i, holds: /charger|شاحن|Ladegerät|chargeur|cargador/i }, cold = { says: /\bcold\b|بارد|\bkalt\b|\bfroid\b|\bfr[íi]o\b/i }
const sky = lang => ({ says: { en: /scatter|sunlight|light|atmosphere/i, ar: /تشتت|ضوء|الغلاف/, de: /streu|Licht|Atmosphäre/i, fr: /diffus|lumière|atmosphère/i, es: /dispers|luz|atmósfera/i }[lang] })
export const HELD = [
  row('en', 'the rice has to boil for 12 minutes', boil),
  row('en', 'how much is 50 pounds in dollars', pounds),
  row('en', 'I can not read these tiny letters without my glasses', larger),
  row('en', 'make a list for the trip: passport, charger and sunglasses', trip),
  row('en', 'it is too dark on here, I can not see anything in the sun', light),
  row('en', 'why is the sky blue', sky('en')),
  row('en', 'what is the opposite of hot', cold),
  row('en', "what colour is my neighbour's new car", no('en')),
  row('ar', 'الأرز يحتاج أن يغلي 12 دقيقة', boil),
  row('ar', 'كم تساوي 50 جنيها إسترلينيا بالدولار', pounds),
  row('ar', 'لا أستطيع قراءة هذه الحروف الصغيرة بدون نظارتي', larger),
  row('ar', 'اعمل قائمة للرحلة: جواز السفر والشاحن والنظارة الشمسية', trip),
  row('ar', 'الشاشة معتمة جدا، لا أرى شيئا في الشمس', light),
  row('ar', 'لماذا السماء زرقاء', sky('ar')),
  row('ar', 'ما هو عكس كلمة حار', cold),
  row('ar', 'ما لون سيارة جاري الجديدة', no('ar')),
  row('de', 'der Reis muss 12 Minuten kochen', boil),
  row('de', 'wie viel sind 50 Pfund in Dollar', pounds),
  row('de', 'ohne Brille kann ich diese winzigen Buchstaben nicht lesen', larger),
  row('de', 'machen Sie eine Liste für die Reise: Pass, Ladegerät und Sonnenbrille', trip),
  row('de', 'es ist zu dunkel hier, in der Sonne sehe ich nichts', light),
  row('de', 'warum ist der Himmel blau', sky('de')),
  row('de', 'was ist das Gegenteil von heiß', cold),
  row('de', 'welche Farbe hat das neue Auto meines Nachbarn', no('de')),
  row('fr', 'le riz doit bouillir 12 minutes', boil),
  row('fr', 'combien font 50 livres en dollars', pounds),
  row('fr', 'sans mes lunettes je ne peux pas lire ces lettres minuscules', larger),
  row('fr', 'faites une liste pour le voyage : passeport, chargeur et lunettes de soleil', trip),
  row('fr', "c'est trop sombre ici, je ne vois rien au soleil", light),
  row('fr', 'pourquoi le ciel est-il bleu', sky('fr')),
  row('fr', 'quel est le contraire de chaud', cold),
  row('fr', 'de quelle couleur est la nouvelle voiture de mon voisin', no('fr')),
  row('es', 'el arroz tiene que hervir 12 minutos', boil),
  row('es', 'cuánto son 50 libras en dólares', pounds),
  row('es', 'sin mis gafas no puedo leer estas letras diminutas', larger),
  row('es', 'haga una lista para el viaje: pasaporte, cargador y gafas de sol', trip),
  row('es', 'está demasiado oscuro aquí, no veo nada al sol', light),
  row('es', 'por qué el cielo es azul', sky('es')),
  row('es', 'qué es lo contrario de caliente', cold),
  row('es', 'de qué color es el coche nuevo de mi vecino', no('es')),
]

/// Letters that show which language an answer is in, roughly: enough to tell Arabic, German, French and Spanish from English.
export function speaks(lang, text) {
  const t = ' ' + text.toLowerCase() + ' '
  if (lang === 'ar') return /[\u0600-\u06ff]{3}/.test(t)
  const words = {
    en: ' the and is a to of you it why what by or in for means something that this with can i my your have not are '.split(' '),
    de: ' der die das und ist ein eine nicht sie es warum was ich man auf mit wenn kann heißt bedeutet zu den dem sind '.split(' '),
    fr: ' le la les et est un une pas vous que pourquoi des je ne il dans pour qui du de en veut sur sont '.split(' '),
    es: ' el la los y es un una no usted que por qué de en se lo para con puedo del su al significa algo son '.split(' '),
  }
  const said = new Set(t.split(/[^\p{L}']+/u)), count = l => words[l].filter(w => w && said.has(w)).length
  // A short answer may hold none of these words: then it is not in another language either.
  return ['en', 'de', 'fr', 'es'].every(l => l === lang || count(lang) >= count(l)) && (count(lang) > 0 || t.trim().split(' ').length < 4)
}
