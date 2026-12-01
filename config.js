// Site-wide settings every visitor gets (see README "공유 키").
//   googleKey: Google Maps Platform key. Browser keys are public by design; restrict it in Google
//              Cloud console to this site's address (HTTP referrer) so it is useless anywhere else.
//   naviProxy: URL of the Cloudflare Worker in worker/navitime-proxy.js, which holds the RapidAPI key.
// Leave a value empty to make visitors enter their own key in 설정.
window.JRM_CONFIG = {
  googleKey: 'AIzaSyDYvpQ5mOi7iTbLCg4_1xLGUStn58dB9OY',
  naviProxy: 'https://jrm-navitime.0814eunsu.workers.dev',
};
