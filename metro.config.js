const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Lets the bundle import Drizzle's generated .sql migrations.
config.resolver.sourceExts.push('sql');

module.exports = config;
