/**
 * @jest-environment node
 */
// Plugin que firma la versión que se instala con la llave propia de NC.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { signRelease } = require('../plugins/withNcSigning');

// Como lo genera expo prebuild.
const GRADLE = `
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            signingConfig signingConfigs.debug
            shrinkResources false
        }
    }`;

describe('plugin de la firma de NC', () => {
  it('la versión que se instala usa la llave de NC; la de desarrollo sigue con la de pruebas', () => {
    const out: string = signRelease(GRADLE);
    expect(out).toContain("def ncFirma = System.getenv('NC_FIRMA')");
    expect(out).toMatch(/release \{\s*\/\/ Caution![^\n]*\n\s*signingConfig signingConfigs\.release/);
    expect(out).toMatch(/debug \{\s*signingConfig signingConfigs\.debug/);
    expect(out).toContain("storeFile file(p.getProperty('storeFile'))");
    expect(out).not.toMatch(/storePassword '(?!android')/);
  });

  it('aplicarlo dos veces no duplica nada', () => {
    const once: string = signRelease(GRADLE);
    expect(signRelease(once)).toBe(once);
  });

  it('si Expo cambia el archivo, se detiene en vez de firmar con la llave de pruebas', () => {
    expect(() => signRelease('android { }')).toThrow(/withNcSigning/);
  });
});
