/**
 * Glitch importer — settings.
 *
 * Fill these in, then run setup() once from the Apps Script editor (see README.md).
 * The AppLovin Report Key is a secret: store it under Project Settings → Script properties
 * as MAX_REPORT_KEY, not in this file.
 */
const CONFIG = {
  // Firebase console → Project settings → General → Project ID.
  FIREBASE_PROJECT_ID: 'glitch-marketing-intelligence',

  // Days are requested in this timezone's "today".
  TIMEZONE: 'Asia/Karachi',

  // AdMob → Settings → Account information → Publisher ID. Leave '' to skip AdMob.
  ADMOB_PUBLISHER_ID: 'pub-4710785786564781',

  // Which Google Analytics properties to read (each Firebase project has one).
  //   'all'            every property the account running this script can see; new projects are picked up by themselves
  //   ['500064220']    only these property IDs (Analytics → Admin → Property details)
  //   []               skip the Firebase check
  GA4_PROPERTY_IDS: 'all',

  // Google Ads customer IDs, digits only (123-456-7890 becomes '1234567890'). Leave [] to skip.
  GOOGLE_ADS_CUSTOMER_IDS: ['9651776792'],
  // Only if you reach those accounts through a manager account: the manager's ID, digits only.
  GOOGLE_ADS_LOGIN_CUSTOMER_ID: '',
  // Google retires API versions about a year after release. If Google Ads imports start failing
  // with an "unsupported version" error, raise this to the current version.
  GOOGLE_ADS_API_VERSION: 'v26',
  // The dashboard is in USD. If a Google Ads account bills in another currency, give the rate
  // to multiply by, e.g. { '1234567890': 0.0036 } for an account billed in PKR.
  GOOGLE_ADS_FX_TO_USD: {},
  // App campaigns are matched to games automatically. For any other campaign type, map
  // campaign ID to game key here, e.g. { '21000000137': 'android_com_glitch_neondrift' }.
  GOOGLE_ADS_CAMPAIGN_GAMES: {},

  // When AdMob is imported too, drop Google's networks from the MAX numbers so that
  // revenue paid by Google is not counted twice.
  MAX_EXCLUDE_GOOGLE: true,

  // Each scheduled run re-imports this many past days, to pick up late corrections.
  LOOKBACK_DAYS: 3,
  // backfill() loads this many days. AppLovin MAX only serves the last 45.
  BACKFILL_DAYS: 45,
  IMPORT_EVERY_HOURS: 6,

  // People to put on the access list during setup(), besides the account that runs it (always a Super Admin).
  // Roles: 'Super Admin', 'Admin', 'Manager', 'Viewer'. Everyone else is added later on the Users page.
  FIRST_USERS: { 'xploziw@gmail.com': 'Super Admin', 'hsyz2019@gmail.com': 'Admin' }
};
