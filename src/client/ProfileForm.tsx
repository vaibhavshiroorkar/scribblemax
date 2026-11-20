import { useState } from "preact/hooks";
import {
  AVATAR_COLORS,
  AVATAR_EXTRAS,
  AVATAR_EYES,
  AVATAR_MOUTHS,
  randomAvatar,
  type Avatar as AvatarData,
} from "../shared/avatar";
import { NAME_MAX_LENGTH } from "../shared/protocol";
import { Avatar } from "./Avatar";
import { saveProfile, type Profile } from "./identity";

interface Props {
  initial: Profile | null;
  submitLabel: string;
  busy?: boolean;
  onSubmit: (p: Profile) => void;
}

/** Steppers for the avatar parts that have names. */
const PARTS: { key: "eyes" | "mouth" | "extra"; label: string; names: readonly string[] }[] = [
  { key: "eyes", label: "Eyes", names: AVATAR_EYES },
  { key: "mouth", label: "Mouth", names: AVATAR_MOUTHS },
  { key: "extra", label: "Extra", names: AVATAR_EXTRAS },
];

// Focus the name box only with a mouse. On phones, autofocus pops the
// keyboard over the page before the player has looked at it.
const focusOnLoad = typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches;

/** Name plus avatar builder. Saves the profile so it is prefilled next time. */
export function ProfileForm({ initial, submitLabel, busy, onSubmit }: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [avatar, setAvatar] = useState<AvatarData>(() => initial?.avatar ?? randomAvatar());

  const step = (key: keyof AvatarData, count: number, by: number) =>
    setAvatar((a) => ({ ...a, [key]: (a[key] + by + count) % count }));

  const submit = (e: Event) => {
    e.preventDefault();
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean) return;
    const profile = { name: clean, avatar };
    saveProfile(profile);
    onSubmit(profile);
  };

  return (
    <form class="profile" onSubmit={submit}>
      <button
        type="button"
        class="avatar-big"
        aria-label="Random avatar"
        title="Tap for a random avatar"
        onClick={() => setAvatar(randomAvatar())}
      >
        <Avatar avatar={avatar} size={104} />
      </button>

      <div class="avatar-colors" role="radiogroup" aria-label="Avatar color">
        {AVATAR_COLORS.map((c, i) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={avatar.color === i}
            aria-label={`Color ${i + 1}`}
            class={`avatar-color ${avatar.color === i ? "active" : ""}`}
            style={{ background: c }}
            onClick={() => setAvatar((a) => ({ ...a, color: i }))}
          />
        ))}
      </div>

      <div class="avatar-parts">
        {PARTS.map(({ key, label, names }) => (
          <div class="part" key={key}>
            <span class="part-label">{label}</span>
            <button
              type="button"
              class="arrow"
              aria-label={`Previous ${label.toLowerCase()}`}
              onClick={() => step(key, names.length, -1)}
            >
              {"<"}
            </button>
            <span class="part-name" aria-live="polite">
              {names[avatar[key]]}
            </span>
            <button
              type="button"
              class="arrow"
              aria-label={`Next ${label.toLowerCase()}`}
              onClick={() => step(key, names.length, 1)}
            >
              {">"}
            </button>
          </div>
        ))}
      </div>

      <input
        class="name-input"
        value={name}
        onInput={(e) => setName(e.currentTarget.value)}
        maxLength={NAME_MAX_LENGTH}
        placeholder="Your name"
        aria-label="Your name"
        autoFocus={focusOnLoad}
        autoComplete="nickname"
        autoCapitalize="words"
        enterKeyHint="go"
        required
      />
      <button class="btn primary big" type="submit" disabled={busy || !name.trim()}>
        {submitLabel}
      </button>
    </form>
  );
}
