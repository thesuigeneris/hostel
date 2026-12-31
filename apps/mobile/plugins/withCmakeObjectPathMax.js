const { withAppBuildGradle } = require('expo/config-plugins');

const ARGUMENT = 'externalNativeBuild { cmake { arguments "-DCMAKE_OBJECT_PATH_MAX=240" } }';

/** Caps CMake object paths at 240 characters so native release builds stay under the Windows path limit. */
module.exports = function withCmakeObjectPathMax(config) {
  return withAppBuildGradle(config, (gradle) => {
    if (!gradle.modResults.contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      gradle.modResults.contents = gradle.modResults.contents.replace(/defaultConfig\s*\{/, (open) => `${open}\n        ${ARGUMENT}`);
    }
    return gradle;
  });
};
