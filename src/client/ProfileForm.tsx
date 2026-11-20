import { useState } from "preact/hooks";
import { AVATAR_COLORS, AVATAR_FACES } from "../shared/avatar";
import { NAME_MAX_LENGTH } from "../shared/protocol";
import { Avatar } from "./Avatar";
import { randomAvatar, saveProfile, type Profile } from "./identity";

interface Props {
  initial: Profile | null;
  submitLabel: string;
  busy?: boolean;
  onSubmit: (p: Profile) => void;
}

/** Name plus avatar picker. Saves the profile so it is prefilled next time. */
export function ProfileForm({ initial, submitLabel, busy, onSubmit }: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [avatar, setAvatar] = useState(initial?.avatar ?? randomAvatar());
  const cycle = (key: "color" | "face", count: number, step: number) =>
    setAvatar((a) => ({ ...a, [key]: (a[key] + step + count) % count }));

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
      <div class="avatar-picker">
        <button
          type="button"
          class="arrow"
          aria-label="Previous color"
          onClick={() => cycle("color", AVATAR_COLORS.length, -1)}
        >
          {"<"}
        </button>
        <button
          type="button"
          class="avatar-big"
          aria-label="Random avatar"
          onClick={() => setAvatar(randomAvatar())}
        >
          <Avatar avatar={avatar} size={96} />
        </button>
        <button
          type="button"
          class="arrow"
          aria-label="Next color"
          onClick={() => cycle("color", AVATAR_COLORS.length, 1)}
        >
          {">"}
        </button>
      </div>
      <button type="button" class="link" onClick={() => cycle("face", AVATAR_FACES, 1)}>
        Change face
      </button>
      <input
        class="name-input"
        value={name}
        onInput={(e) => setName(e.currentTarget.value)}
        maxLength={NAME_MAX_LENGTH}
        placeholder="Your name"
        aria-label="Your name"
        autoFocus
        required
      />
      <button class="btn primary big" type="submit" disabled={busy || !name.trim()}>
        {submitLabel}
      </button>
    </form>
  );
}
