export function PublishSchemaButton({
  disabled,
  pending,
  onPublish,
}: {
  disabled: boolean;
  pending: boolean;
  onPublish: () => Promise<void>;
}) {
  return (
    <button
      type="button"
      className="button button-primary"
      onClick={() => {
        void onPublish();
      }}
      disabled={disabled}
    >
      {pending ? 'Публикация…' : 'Опубликовать схему'}
    </button>
  );
}
