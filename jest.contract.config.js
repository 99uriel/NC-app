// Configuración aparte para la prueba de contrato: Node puro, con el fetch real de Node.
// (El preset jest-expo reemplaza fetch por una versión de prueba.)
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/contract.test.ts'],
  transform: { '\\.[jt]sx?$': 'babel-jest' },
};
