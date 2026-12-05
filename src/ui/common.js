import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, MessageFlags, ModalBuilder, StringSelectMenuBuilder,
  TextInputBuilder, TextInputStyle, escapeMarkdown,
} from 'discord.js';

export const row = (...c) => new ActionRowBuilder().addComponents(...c);

export function btn(id, label, { emoji, style = 'Secondary', disabled = false } = {}) {
  const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle[style]).setDisabled(disabled);
  return emoji ? b.setEmoji(emoji) : b;
}

export function select(id, placeholder, options, { min = 1, max = 1 } = {}) {
  return new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).setMinValues(min).setMaxValues(max).addOptions(options);
}

export function modal(id, title, fields) {
  return new ModalBuilder().setCustomId(id).setTitle(title).addLabelComponents(fields.map((f) => {
    const input = new TextInputBuilder().setCustomId(f.id).setStyle(f.long ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(f.required ?? true).setMaxLength(f.max ?? 100);
    if (f.value) input.setValue(f.value);
    if (f.placeholder) input.setPlaceholder(f.placeholder);
    const label = new LabelBuilder().setLabel(f.label).setTextInputComponent(input);
    return f.hint ? label.setDescription(f.hint) : label;
  }));
}

export const secret = (content, components = []) => ({ content, components, flags: MessageFlags.Ephemeral });
/** Thay toàn bộ nội dung một bảng riêng tư. */
export const replace = (content, components = [], embeds = []) => ({ content, components, embeds });

export const clean = (s, max = 24) => escapeMarkdown([...s].slice(0, max).join(''));
export const roleText = (r) => `${r.emoji ? r.emoji + ' ' : ''}**${r.name}**`;
export const roleLimit = (r) => (r.limit ? `${r.limit} chỗ` : 'không giới hạn');
