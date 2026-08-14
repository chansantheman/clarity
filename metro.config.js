/**
 * Metro config — the Expo default, plus `.riv`.
 *
 * This file did not exist before: the project ran on Expo's defaults, and it
 * still does apart from one line. Rive documents are binary assets, and Metro's
 * default `assetExts` does not include `riv`, so `require('…/badge-pin.riv')`
 * would be resolved as a *source module* and fail to parse. Adding the extension
 * lets `rive-react-native`'s `source` prop take a normal Metro asset, which is
 * what makes the badge art work over Fast Refresh in development and get bundled
 * into the app for release.
 *
 * Keep this file minimal. Everything else about the bundler should stay Expo's
 * default so an SDK upgrade has nothing here to fight with.
 */

const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.resolver.assetExts = [...config.resolver.assetExts, 'riv'];

module.exports = config;
