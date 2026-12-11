/* Glitch Marketing Intelligence — site configuration.
 *
 * `firebase` below is the web app config from the Firebase console
 * (Project settings → General → Your apps). It is not a secret: every Firebase
 * website ships it, and access is controlled by sign-in and firestore.rules.
 */
window.GLITCH_CONFIG = {
  appName: 'Glitch Marketing Intelligence',
  shortName: 'GMI',
  version: '1.0.0',

  // Firebase web app config for the project "glitch-marketing-intelligence".
  // Set this to null to run on built-in sample data instead.
  firebase: {
    apiKey: 'AIzaSyAyXS9jJ60Tq40CvsI4vCG2xIDR7IMu24c',
    authDomain: 'glitch-marketing-intelligence.firebaseapp.com',
    projectId: 'glitch-marketing-intelligence',
    storageBucket: 'glitch-marketing-intelligence.firebasestorage.app',
    messagingSenderId: '212957377883',
    appId: '1:212957377883:web:13d64c1529361f575dd67e'
  },

  defaultRange: 'last30',      // today | yesterday | last7 | last14 | last30 | thisMonth | lastMonth | last90
  defaultTimezone: 'Asia/Karachi',
  compareToPreviousPeriod: true // loads the previous period too, to show change on the KPI tiles
};

window.GLITCH_ASSETS = {
  mark: 'assets/logo-mark.png',
  full: 'assets/logo-full.png'
};
