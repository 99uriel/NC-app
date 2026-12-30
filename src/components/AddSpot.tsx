import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { ApiError } from '../api/errors';
import { useAuth } from '../auth/AuthProvider';
import { workErrorText } from '../orders/work';
import { Text } from './Text';
import { Chip } from './ui';

const RACKS = { pending: 'Recibido', ready: 'Listo' } as const;

// Alta de un estante desde el celular. Se guarda en la PC; el nombre queda como "Recibido A1".
// onDone también corre tras un error: si la PC sí lo guardó, aparece en la lista.
export function AddSpot({ disabled, onDone }: { disabled: boolean; onDone: () => void }) {
  const { request } = useAuth();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<keyof typeof RACKS>('pending');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const spot = name.trim().toUpperCase();
  const blocked = disabled || saving || !spot;

  async function save() {
    if (blocked) return;
    setSaving(true);
    setError(null);
    const label = `${RACKS[kind]} ${spot}`;
    try {
      await request((c) => c.addLocation({ code: label, label, kind }));
      setName('');
    } catch (e) {
      const unsure = e instanceof ApiError && (e.kind === 'network' || e.kind === 'timeout');
      setError(unsure ? 'No se pudo confirmar con la PC. Mira si el estante ya aparece antes de repetirlo.' : workErrorText(e));
    } finally {
      setSaving(false);
      onDone();
    }
  }

  return (
    <View className="mt-2">
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" className="min-h-[44px] justify-center self-start active:opacity-70">
        <Text className="text-sm text-cafe/70 underline">{open ? 'Cerrar' : 'Agregar estante'}</Text>
      </Pressable>
      {open ? (
        <>
          <View className="mb-2 flex-row gap-2">
            <Chip label="Recibido" active={kind === 'pending'} onPress={() => setKind('pending')} />
            <Chip label="Pedidos listos" active={kind === 'ready'} onPress={() => setKind('ready')} />
          </View>
          <TextInput
            accessibilityLabel="Letra y número del estante"
            className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
            value={name}
            onChangeText={setName}
            editable={!saving}
            autoCapitalize="characters"
            placeholder="Letra y número, por ejemplo A1"
            placeholderTextColor="#392B2480"
            maxLength={12}
          />
          <Pressable
            onPress={() => void save()}
            disabled={blocked}
            accessibilityRole="button"
            className={`mt-2 h-12 items-center justify-center rounded-full border-[1.5px] border-cafe active:opacity-70 ${blocked ? 'opacity-40' : ''}`}>
            <Text className="text-sm font-semibold text-cafe">Guardar estante</Text>
          </Pressable>
          {error ? <Text accessibilityLiveRegion="polite" className="mt-2 text-sm text-red-800">{error}</Text> : null}
        </>
      ) : null}
    </View>
  );
}
