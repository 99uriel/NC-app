import { Text as NativeText } from 'react-native';
import type { TextProps } from 'react-native';

// Android no deja fijar una letra para toda la app: cada texto pasa por aquí para usar Inter.
// Un título con font-serif le gana a font-sans (Tailwind la define después).
export function Text({ className, ...props }: TextProps) {
  return <NativeText className={className ? `font-sans ${className}` : 'font-sans'} {...props} />;
}
