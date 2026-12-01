export function RestartMachineButton({
  disabled,
  pending,
  onRestart,
}: {
  disabled: boolean;
  pending: boolean;
  onRestart: () => Promise<void>;
}) {
  return (
    <button
      type="button"
      className="runtime-link"
      onClick={() => {
        void onRestart();
      }}
      disabled={disabled}
      title="Начать заново по последней схеме"
    >
      {pending ? 'Перезагрузка…' : 'Перезагрузить'}
    </button>
  );
}
