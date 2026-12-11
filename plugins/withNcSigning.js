// Firma de la APK con la llave propia de NC, no con la de pruebas que comparten todas las apps.
// La llave y sus contraseñas viven fuera del repo; NC_FIRMA apunta a su archivo .properties.
// Sin NC_FIRMA la versión que se instala no se arma (Android: "Keystore file not set"); la de
// desarrollo sigue igual. Ver docs/certificado-nc.md.
const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_CONFIG = `
        release {
            def ncFirma = System.getenv('NC_FIRMA')
            if (ncFirma) {
                def p = new Properties()
                file(ncFirma).withInputStream { p.load(it) }
                storeFile file(p.getProperty('storeFile'))
                storePassword p.getProperty('storePassword')
                keyAlias p.getProperty('keyAlias')
                keyPassword p.getProperty('keyPassword')
            }
        }`;

function signRelease(gradle) {
  if (gradle.includes("System.getenv('NC_FIRMA')")) return gradle;
  const release = gradle.replace(/(\brelease\s*\{[^}]*?)signingConfig signingConfigs\.debug/, '$1signingConfig signingConfigs.release');
  const result = release.replace(/(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/, `$1${RELEASE_CONFIG}`);
  if (release === gradle || result === release) {
    throw new Error('withNcSigning: no se encontró la firma en android/app/build.gradle; revisa el plugin.');
  }
  return result;
}

function withNcSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = signRelease(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withNcSigning;
module.exports.signRelease = signRelease;
