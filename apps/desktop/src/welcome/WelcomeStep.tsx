import { Icon, type IconName } from "../ui/Icon";

const LINES: { icon: IconName; title: string; detail: string }[] = [
  { icon: "select", title: "Select text, press a shortcut.", detail: "In any app: a browser, a PDF, your email." },
  { icon: "pick", title: "Or pick text on the screen.", detail: "For text you can't select, like in an image." },
  { icon: "private", title: "Stays on your Mac.", detail: "The voice runs on your Mac. Your text is never sent anywhere." },
];

export function WelcomeStep() {
  return (
    <>
      {/* A placeholder until the new logo exists. */}
      <div className="setup-hero">
        <Icon name="voice" />
      </div>
      <h1 id="step-title" tabIndex={-1}>
        Welcome to Voisynk
      </h1>
      <p className="soft">Reads text from anywhere aloud, highlighting each word as it's spoken.</p>
      <ul className="setup-features">
        {LINES.map((line) => (
          <li key={line.title}>
            <Icon name={line.icon} />
            <span>
              <b>{line.title}</b>
              {line.detail}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
