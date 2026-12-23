// The one deny list. Every open, by any part of this program, asks here first with the path it was
// given, and again with the path that was really opened. Pure: no disk is touched.

// Parts of a path that are never opened, wherever they are. Lower case.
const NEVER = [
  // Hidden homes of keys and accounts.
  /^\.(ssh|gnupg|gpg|pki|password-store|aws|azure|kube|docker|netrc|_netrc|npmrc|pypirc|pgpass|my\.cnf|git-credentials|electrum|bitcoin|ethereum|vault-token|authinfo|msmtprc|fetchmailrc)(\..*)?$/,
  /^\.env(\..+)?$/, /_history$/, /^\.?(lesshst|viminfo)$/,
  // Password stores and key rings.
  /^(keyrings?|keychains?|kwalletd?\d?|\.?1password|bitwarden|keepassxc?|lastpass|dashlane|enpass)$/,
  /\.(kdbx?|kwallet|keyring|keychain(-db)?|agilekeychain|opvault|1pux|1pif|psafe3|enpassdb|walletx?)$/, /^wallet\.dat$/,
  // Keys, certificates with keys, and connections that hold them.
  /^(id|ssh|identity)_(rsa|dsa|ecdsa|ed25519|xmss)/, /^secring/,
  /\.(pem|key|p8|p12|pfx|ppk|jks|keystore|gpg|pgp|asc|ovpn|mobileprovision)$/,
  // What browsers and mail programs call their stores, also in a copied profile.
  /^(logins(-backup)?|signons\d*|key[34]|cert[89]|cookies|formhistory|permissions|webappsstore|sessionstore|autofill-profiles|signedinuser)\.(json|db|sqlite|jsonlz4|baklz4|js)(-\w+)?$/,
  /^(logins|cookies)\.(txt|csv)$/, /\.(jsonlz4|baklz4)$/,
  /^(login data( for account)?|web data|local state|session storage|local storage|extension cookies|safe browsing cookies|indexeddb|service worker|sessionstore-backups|trusted vault|cookies\.binarycookies|history\.db)(-journal)?$/,
  // Mail and messages.
  /\.(mbox|mbx|eml|emlx|msf|pst|ost|olm|nsf|dbx)$/, /^(maildir|imapmail|tdata|chat\.db(-\w+)?|msgstore.*|chatstorage\.sqlite(-\w+)?|signal\.db|sms\.db)$/,
  // Lists of secrets people write themselves.
  /(^|[^a-z])(passwords?|passwd|passphrases?|passw(o|ö)rter|kennw(o|ö)rter|contraseñas?|mots? de passe|credentials?|private[-_ ]?keys?|api[-_ ]?keys?|access[-_ ]?tokens?|recovery[-_ ]?(codes?|keys?|phrases?)|backup[-_ ]?codes?|seed[-_ ]?phrases?)([^a-z]|$)/,
  /^(secrets?|tokens?|otp|2fa|totp|pins?)(\.[a-z0-9]{1,5})?$/,
];
// These are fine as the name of a folder ("Recipes/Cookies"), but as a file they are a browser's.
const NEVER_FILE = [/^(cookies|history|visited links|top sites|favicons|shortcuts|sessions?|current (session|tabs)|last (session|tabs)|network action predictor)(-journal)?$/, /^identity$/];

// Inside the folders where programs keep their own things nothing is opened except these.
const OWN = /^~\/(\.[^/]+|snap|library|appdata)(\/|$)/;
const OWN_FILES = [
  /^~\/\.config\/(user-dirs\.dirs|kdeglobals|gtk-[34]\.0\/settings\.ini|obsidian\/obsidian\.json|heme\/(shelves|exports)\.json|background)$/,
  /^~\/\.local\/share\/(backgrounds|wallpapers)\/[^/]+\.(png|jpe?g|webp)$/,
  /^~\/\.local\/share\/(applications|flatpak\/(exports|app)\/.+)\/[^/]+\.desktop$/,
  /^~\/\.local\/share\/(evolution\/calendar\/[^/]+|korganizer)\/[^/]+\.ics$/,
  /^~\/(\.mozilla|\.config\/mozilla|snap\/firefox\/common\/\.mozilla|\.var\/app\/org\.mozilla\.firefox\/(\.mozilla|config\/mozilla))\/firefox\/(profiles\.ini|[^/]+\/places\.sqlite(-wal)?)$/,
  /^~\/(library\/application support\/firefox|appdata\/roaming\/mozilla\/firefox)\/(profiles\.ini|profiles\/[^/]+\/places\.sqlite(-wal)?)$/,
  /^~\/(\.thunderbird|snap\/thunderbird\/common\/\.thunderbird|\.var\/app\/org\.mozilla\.thunderbird\/\.thunderbird|appdata\/roaming\/thunderbird|library\/thunderbird)\/(profiles\.ini|(profiles\/)?[^/]+\/calendar-data\/(local|cache)\.sqlite(-wal)?)$/,
  /^~\/(\.config|snap|\.var\/app|library\/application support|appdata\/local|appdata\/roaming)\/.+\/(default|profile \d+)\/bookmarks$/,
  /^~\/library\/(safari\/bookmarks|preferences\/\.globalpreferences)\.plist$/, /^~\/library\/calendars\/.+\.ics$/,
  /^~\/appdata\/roaming\/(heme\/(shelves|exports)\.json|obsidian\/obsidian\.json|microsoft\/windows\/themes\/transcodedwallpaper)$/,
  /^~\/library\/application support\/(heme\/(shelves|exports)\.json|obsidian\/obsidian\.json)$/,
];
const OWN_FOLDERS = [
  /^~\/\.config\/heme$/, /^~\/\.local\/share\/(applications|flatpak\/exports\/share\/applications)(\/.*)?$/, /^~\/\.local\/share\/(evolution\/calendar(\/[^/]+)?|korganizer)$/,
  /^~\/library\/calendars(\/.*)?$/, /^~\/library\/application support\/heme$/, /^~\/library$/, /^~\/appdata\/roaming\/heme$/,
  /^~\/appdata\/roaming\/microsoft\/windows\/start menu(\/.*)?$/,
];
// Never opened outside the home either, nor offered as a shelf.
const SYSTEM = [
  /^\/(proc|sys|dev|boot|root|lost\+found)(\/|$)/, /^\/(var\/)?run(?!\/media\/)(\/|$)/, /^\/var\/(mail|spool|log|db|backups)(\/|$)/,
  /^\/var\/lib(?!\/(flatpak|snapd\/desktop)(\/|$))(\/|$)/, /^\/private\/(etc|var)(\/|$)/,
  /^\/etc\/(shadow|gshadow|sudoers|ssh|ssl\/private|networkmanager|wireguard|openvpn|krb5)/,
];

/// `bases` are pairs of a real folder and what it is called in the lists above: the home is "~".
export function denyList(bases) {
  const list = bases.filter(b => b[0]).map(([at, name]) => [flat(at), name]).sort((a, b) => b[0].length - a[0].length);
  /// Why `path` may not be opened, or "".
  return function denied(path, folder = false) {
    let p = flat(path);
    if (/[\0-\x1f\x7f]/.test(p)) return 'its name has characters that can\'t be shown';
    let inside = false;
    for (const [at, name] of list) if (p === at || p.startsWith(at + '/')) { p = name + p.slice(at.length); inside = name[0] === '~'; break; }
    const low = p.toLowerCase().normalize('NFC');
    const parts = low.split('/').filter(x => x && x !== '~');
    if (parts.includes('..')) return 'its path goes up';
    if (parts.some(x => NEVER.some(r => r.test(x)))) return 'it may hold secrets or private messages';
    if (!folder && parts.length && NEVER_FILE.some(r => r.test(parts.at(-1)))) return 'it may hold secrets or private messages';
    if (!inside && SYSTEM.some(r => r.test(low))) return 'it belongs to the system';
    if (inside && OWN.test(low)) return (folder ? OWN_FOLDERS : OWN_FILES).some(r => r.test(low)) ? '' : 'it belongs to a program';
    if (parts.some(x => x.startsWith('.'))) return 'it is hidden';
    return '';
  };
}

const flat = p => p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/(.)\/$/, '$1');

/// The start of a file that is a key whatever it is called.
export const looksLikeKey = head => /^(\uFEFF)?\s*(-----BEGIN [A-Z ]*(PRIVATE KEY|PGP MESSAGE)|PuTTY-User-Key-File|openssh-key-v1|age-secret-key-)/i.test(head) || head.startsWith('\x03\xd9\xa2\x9a');
