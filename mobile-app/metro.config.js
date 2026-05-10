const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const config = getDefaultConfig(__dirname);

if (process.env.CI) {
  config.resolver.useWatchman = false;
}

module.exports = withNativeWind(config, { input: "./global.css" });
