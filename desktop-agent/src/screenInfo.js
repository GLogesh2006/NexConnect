const os = require('os');

/**
 * Returns metadata about the local host machine to register with RemoteConnect Pro.
 * Screen video tracks are captured via WebRTC getDisplayMedia in the host browser
 * (or via Electron desktopCapturer when bundled as a desktop app) so both browser
 * and native control layers work seamlessly together.
 */
function getHostInfo() {
  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    cpus: os.cpus().length,
    memoryGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10
  };
}

module.exports = { getHostInfo };
