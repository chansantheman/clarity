const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// woff2: marketing web fonts. riv: Rive badge art (see constants/badge-rive.ts).
config.resolver.assetExts.push('woff2', 'riv');

module.exports = config;
