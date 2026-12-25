// What the prompt field does on both pages.

export const MAX = 300;
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export function setUpField(form, { onSubmit } = {}) {
  const field = form.elements.prompt;
  const note = form.querySelector('.composer-note');
  form.noValidate = true;

  const update = () => {
    field.style.height = 'auto';
    field.style.height = field.scrollHeight + 'px';
    const left = MAX - field.value.length;
    note.textContent = left > 50 ? '' : left ? `${plural(left, 'character')} left` : 'That\'s the 300-character limit.';
  };

  field.addEventListener('input', () => {
    if (/[\r\n]/.test(field.value)) field.value = field.value.replace(/\s*[\r\n]+\s*/g, ' ');
    update();
  });
  field.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    form.requestSubmit();
  });
  form.addEventListener('submit', event => {
    if (!field.value.trim()) {
      event.preventDefault();
      note.textContent = 'Say what\'s going on first.';
      field.focus();
      return;
    }
    onSubmit?.(event, field.value.trim());
  });
  addEventListener('resize', update);
  update();
  return { field, update, set(text) { field.value = text; update(); } };
}
