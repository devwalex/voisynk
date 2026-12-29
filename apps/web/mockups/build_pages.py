"""Builds the Voisynk sub-page mockups (Help, What's new, Privacy, Not found) from one template."""
import sys

OUT = sys.argv[1]

DL = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 10.5 5 5 5-5"/><path d="M5 20h14"/></svg>'
ARR = '<svg class="arr" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11 11 5"/><path d="M6 5h5v5"/></svg>'
GO = '<svg class="go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>'
INFO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>'
DMG = "https://github.com/devwalex/voisynk/releases/latest/download/Voisynk.dmg"
GH = "https://github.com/devwalex/voisynk"

OPT = '<span class="k"><small>⌥</small>option</span>'
SHIFT = '<span class="k"><small>⇧</small>shift</span>'
SPACE = '<span class="k">space</span>'
LEFT = '<span class="k">←</span>'
RIGHT = '<span class="k">→</span>'


def page(name, title, desc, body, current):
    links = [("index.html#features", "Features", None), ("help.html", "Help", "help"), ("changelog.html", "What’s new", "changelog"), ("privacy.html", "Privacy", "privacy"), (GH, "GitHub", None)]
    nav = "".join(f'<a href="{h}"{" aria-current=\"page\"" if c == current else ""}>{t}</a>' for h, t, c in links)
    return f'''<!doctype html>
<html lang="en" data-theme="system">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} (mockup)</title>
<meta name="description" content="{desc}">
<script>document.documentElement.dataset.theme = localStorage.getItem("theme") || "system";</script>
<link rel="stylesheet" href="site.css">
<link rel="stylesheet" href="ss.css">
<link rel="stylesheet" href="pages.css">
</head>
<body>
<a class="skip" href="#main" style="position:absolute;left:-999px">Skip to the text</a>
<header class="site-nav" id="nav">
  <div class="wrap">
    <a class="logo" href="index.html"><img src="mac/voisynk.png" alt="">Voisynk</a>
    <nav aria-label="Main">{nav}
      <button class="theme" type="button" id="theme-cycle" aria-label="Appearance"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg></button>
      <a class="cta" href="{DMG}">{DL}Download</a>
    </nav>
  </div>
</header>
<main id="main">
{body}
</main>
{FOOTER}
<div class="mock" aria-hidden="true"><small>Mockup only.{ {"changelog": " On the real site this page is built from CHANGELOG.md.", "help": " On the real site this text comes from the README’s Help."}.get(current, "") }</small></div>
<script src="pages.js"></script>
</body>
</html>
'''


FOOTER = f'''<footer class="closing">
  <canvas id="dust2" aria-hidden="true"></canvas>
  <div class="final small">
    <h2>Your eyes and ears on the same line.</h2>
    <div class="buttons"><a class="btn btn-primary" href="{DMG}">{DL}Download for Mac</a></div>
    <p class="fine"><span>Free</span><span>macOS 15.2 or later</span><span>Apple Silicon (M1 or later)</span></p>
  </div>
  <div class="wrap">
    <div class="foot-grid">
      <div class="foot-brand">
        <a class="logo" href="index.html" style="color:#fff"><img src="mac/voisynk.png" alt="">Voisynk</a>
        <p>A free app that reads any text aloud and highlights each word as it’s spoken.</p>
        <div class="seg" role="group" aria-label="Appearance">
          <button type="button" data-set="system" aria-label="Match the system"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg></button>
          <button type="button" data-set="light" aria-label="Light"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>
          <button type="button" data-set="dark" aria-label="Dark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg></button>
        </div>
      </div>
      <div class="foot-col"><h4>Voisynk</h4><a href="index.html#how">How it works</a><a href="index.html#features">Features</a><a href="{DMG}">Download</a><a href="changelog.html">What’s new</a><a href="privacy.html">Privacy</a></div>
      <div class="foot-col"><h4>Help</h4><a href="help.html#start">Getting started</a><a href="help.html#ways">Ways to read</a><a href="help.html#bar">The reading bar</a><a href="help.html#settings">Settings</a><a href="help.html#problems">If something goes wrong</a></div>
      <div class="foot-col"><h4>Open source</h4><a href="{GH}">Code on GitHub{ARR}</a><a href="{GH}/issues">Suggest an idea{ARR}</a><a href="{GH}/blob/main/LICENSE">MIT licence{ARR}</a><a href="{GH}#credits">Credits{ARR}</a></div>
    </div>
    <div class="foot-bottom">
      <span>Voisynk runs on your computer. No account, and nothing you read leaves it.</span>
      <span>© 2026 Voisynk</span>
      <span class="tm">Mac and macOS are trademarks of Apple Inc. Voisynk is not affiliated with Apple. Voices by Kokoro (Apache 2.0).</span>
    </div>
  </div>
  <div class="wordmark" aria-hidden="true"><span>Voisynk</span></div>
</footer>'''


def head(title, lead, meta=""):
    return f'''<section class="page-head"><div class="wrap">
  <h1 class="reads">{title}</h1>
  <p class="lead">{lead}</p>{meta}
</div></section>'''


def toc(items, extra=""):
    lis = "".join(f'<li><a href="#{i}">{t}</a></li>' for i, t in items)
    return f'<aside class="toc" aria-label="On this page"><h2>On this page</h2><ol>{lis}</ol>{extra}</aside>'


def qa(q, a):
    return f'<div class="qa"><h3><button type="button" aria-expanded="false">{q}<span class="pm" aria-hidden="true"></span></button></h3><div class="a"><div><div class="in">{a}</div></div></div></div>'


def path(p):
    return f'<div class="path"><span>{p}</span><button class="copy" type="button" data-copy="{p}">Copy</button></div>'


# ------------------------------------------------------------------ Help
help_items = [("start", "Getting started"), ("ways", "Ways to read"), ("bar", "The reading bar"), ("settings", "Settings"), ("permissions", "The two permissions"), ("problems", "If something goes wrong"), ("uninstall", "Uninstalling")]
help_body = head("How can we help?", "Everything about using Voisynk, in plain words. Can’t find it here? Ask on GitHub and we’ll answer.") + f'''
<div class="wrap doc">
{toc(help_items, f'<p class="help-more">Still stuck? <a href="{GH}/issues">Ask on GitHub</a></p>')}
<div class="prose">
  <div class="cards3" style="margin-bottom:64px">
    <a class="qcard" href="#uninstall">{GO}<b>Uninstalling</b><span>One click removes everything.</span></a>
    <a class="qcard" href="#q-shortcut">{GO}<b>Nothing happens</b><span>When you press the shortcut.</span></a>
    <a class="qcard" href="#q-highlight">{GO}<b>No highlight on the text</b><span>Why some apps show the panel instead.</span></a>
  </div>

  <section id="start">
    <h2>Getting started</h2>
    <p class="lede">Voisynk takes a few minutes to set up. After that it waits in the menu bar until you need it.</p>
    <h3>What you need</h3>
    <ul>
      <li>A Mac with Apple Silicon (M1 or later), on macOS 15.2 or later.</li>
      <li>An internet connection the first time you open it. After that, Voisynk works offline.</li>
      <li>About 1.5 GB of free space.</li>
    </ul>
    <h3>Install</h3>
    <ol class="steps-list">
      <li><b>Download Voisynk and open the file.</b>Drag Voisynk into your Applications folder.</li>
      <li><b>Open Voisynk.</b>The first time, macOS asks if you’re sure you want to open an app downloaded from the internet. Click <strong>Open</strong>. After that it lives in the menu bar at the top of your screen, not in the Dock.</li>
      <li><b>Follow setup.</b>It asks for two permissions, lets you choose where Voisynk’s panel shows and which shortcuts to use, and lets you try it. The voice downloads while you go: about 600 MB, once.</li>
    </ol>
    <div class="note">{INFO}<p>When there’s a new version, Voisynk asks before installing it. You can read what changed on <a href="changelog.html">What’s new</a>.</p></div>
  </section>


  <section id="ways">
    <h2>Ways to read</h2>
    <p>Every way starts from Voisynk’s icon in the menu bar, and the common ones have a shortcut too.</p>
    <div class="table">
      <div class="tr th"><span>To</span><span>Do this</span></div>
      <div class="tr"><span>Read what you selected</span><span>Select text, then press {OPT} {SPACE} <span class="or">or</span> choose <strong>Read selection</strong></span></div>
      <div class="tr"><span>Read text off the screen</span><span>Press {OPT} {SHIFT} {SPACE} <span class="or">or</span> choose <strong>Pick from screen</strong>, then drag a box around the text. It works on pictures, and on PDFs that won’t let you select the words.</span></div>
      <div class="tr"><span>Read what you copied</span><span>Choose <strong>Read clipboard</strong></span></div>
      <div class="tr"><span>Jump to a word</span><span>While Voisynk reads, hold {OPT} and click a word in the text. In the panel, just click it.</span></div>
    </div>
    <p style="margin-top:16px">Voisynk starts reading as soon as you pick the text. To start it yourself instead, turn off <strong>Start reading as soon as text is picked</strong> in Settings → General.</p>
  </section>

  <section id="bar">
    <h2>The reading bar</h2>
    <p>While Voisynk reads, a small bar sits on your screen. Hover a part to find it below.</p>
    <div class="rbar-fig">
      <div class="rb" id="rb">
        <span class="b" data-n="1"><span class="n">1</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5v14"/><path d="M18 6 9 12l9 6z"/></svg></span>
        <span class="b pp" data-n="2"><span class="n">2</span><svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg></span>
        <span class="b" data-n="3"><span class="n">3</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5v14"/><path d="M6 6l9 6-9 6z"/></svg></span>
        <span class="b" data-n="4"><span class="n">4</span><svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg></span>
        <span class="pill" data-n="5"><span class="n">5</span>1.25×<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" style="width:11px;height:11px"><path d="m6 9 6 6 6-6"/></svg></span>
        <span class="pill" data-n="6"><span class="n">6</span>Heart<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" style="width:11px;height:11px"><path d="m6 9 6 6 6-6"/></svg></span>
      </div>
    </div>
    <ul class="legend" id="legend">
      <li data-n="1"><span class="n">1</span><span><b>Previous sentence</b>. Or press {LEFT}</span></li>
      <li data-n="2"><span class="n">2</span><span><b>Play</b> and <b>Pause</b></span></li>
      <li data-n="3"><span class="n">3</span><span><b>Next sentence</b>. Or press {RIGHT}</span></li>
      <li data-n="4"><span class="n">4</span><span><b>Stop</b> reading</span></li>
      <li data-n="5"><span class="n">5</span><span><b>Speed</b>, from 0.75× to 2×</span></li>
      <li data-n="6"><span class="n">6</span><span><b>Voice</b>: one of six</span></li>
    </ul>
    <div class="note">{INFO}<p>Where an app can’t show the highlight, the panel shows the text above these buttons, highlighted there. Click any word in it to read from that word.</p></div>
  </section>

  <section id="settings">
    <h2>Settings</h2>
    <p>Open Settings from Voisynk’s icon in the menu bar. It has five sections.</p>
    <div class="setwin">
      <div class="bar"><span class="lights"><i></i><i></i><i></i></span>Settings</div>
      <div class="tabs2" role="tablist" aria-label="Settings sections">
        <button role="tab" aria-selected="true" data-p="general">General</button><button role="tab" aria-selected="false" data-p="highlight">Highlight</button><button role="tab" aria-selected="false" data-p="voice">Voice</button><button role="tab" aria-selected="false" data-p="perm">Permissions</button><button role="tab" aria-selected="false" data-p="updates">Updates</button>
      </div>
      <div class="pane on" data-p="general"><div class="grp">
        <div class="row"><span>Read selection</span><span class="kf">⌥ Space</span></div>
        <div class="row"><span>Pick from screen</span><span class="kf">⌥ ⇧ Space</span></div>
        <div class="row"><span>Start reading as soon as text is picked</span><span class="sw on"></span></div>
        <div class="row"><span>Show the panel</span><span class="pos" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i class="on"></i></span></div>
        <div class="row"><span>Launch at Startup</span><span class="sw on"></span></div>
      </div><p class="caption2">Your shortcuts, whether reading starts by itself, where the panel sits, and whether Voisynk opens when your Mac starts.</p></div>
      <div class="pane" data-p="highlight"><div class="grp">
        <div class="row"><span>Highlight the spoken word</span><span class="sw on"></span></div>
        <div class="row"><span>Style</span><span class="sel">Fill</span></div>
        <div class="row"><span>Colour</span><span class="swatch"></span></div>
        <div class="row"><span>Show a band over the sentence</span><span class="sw on"></span></div>
      </div><p class="caption2">Fill, underline or outline, in any colour, with or without a band over the sentence being read.</p></div>
      <div class="pane" data-p="voice"><div class="grp">
        <div class="row"><span class="okd">Ready</span></div>
        <div class="row"><span>Runs on</span><span class="sel">Auto</span></div>
        <div class="row"><span>Model<small>Natural-sounding English voices · 6 voices · 330 MB</small></span><span class="sel">Kokoro</span></div>
      </div><p class="caption2">The voice’s state, what it runs on, and the model. Pick the voice itself from the reading bar.</p></div>
      <div class="pane" data-p="perm"><div class="grp">
        <div class="row"><span>Accessibility<small>To read the text you select</small></span><span class="okd">Allowed</span></div>
        <div class="row"><span>Screen Recording<small>To read text you pick on the screen</small></span><span class="okd">Allowed</span></div>
      </div><p class="caption2">Whether each permission is on, with a button to open System Settings when it isn’t.</p></div>
      <div class="pane" data-p="updates"><div class="grp">
        <div class="row"><span>Voisynk 0.1.0</span></div>
        <div class="row"><span>Check for updates automatically</span><span class="sw on"></span></div>
        <div class="row"><span>Voisynk is up to date</span><span class="sel">Check now</span></div>
      </div><p class="caption2">Voisynk checks at launch and every 6 hours, and asks before installing. Turn checking off here.</p></div>
    </div>
  </section>

  <section id="permissions">
    <h2>The two permissions</h2>
    <p>macOS asks you to allow these once, during setup.</p>
    <ul>
      <li><strong>Accessibility</strong> lets Voisynk read the text you select, and highlight the words in the app you’re reading.</li>
      <li><strong>Screen Recording</strong> lets it read text off the screen when you pick it with {OPT} {SHIFT} {SPACE}. Nothing is recorded or kept: it looks once at the part you pick.</li>
    </ul>
    <p>You can turn either off at any time in System Settings → Privacy &amp; Security. Voisynk tells you when a feature needs one.</p>
    <p>On macOS 27, the first time you pick text off the screen, macOS also asks once whether Voisynk may look at the screen directly. Allow it, and it won’t ask again.</p>
  </section>

  <section id="problems">
    <h2>If something goes wrong</h2>
    <div class="faq2">
      <div id="q-shortcut">{qa("Nothing happens when I press the shortcut.", "<p>Check that Voisynk is allowed in System Settings → Privacy &amp; Security → Accessibility. A coloured dot on Voisynk’s menu bar icon means something needs your attention: click the icon to see what.</p><p>If another app uses the same keys, choose another shortcut in Voisynk’s Settings → General.</p>")}</div>
      <div id="q-highlight">{qa("The highlight doesn’t show on the text.", "<p>Some apps don’t let other apps see where their words are. Voisynk then shows the text in its panel, with the highlight there. Picking the text off the screen (⌥⇧Space) works in more apps.</p>")}</div>
      {qa("How do I change the voice or the speed?", "<p>With the voice and speed buttons on the <a href='#bar'>reading bar</a>. How the highlight looks is in Settings → Highlight.</p>")}
      {qa("Voisynk showed an error.", "<p>Most errors say what to do next. If one keeps coming back, choose <strong>Report this problem</strong> in the message. You see everything in the report before it’s sent, it never includes what you read, and nothing is sent unless you click Send. <a href='privacy.html#reports'>What a report holds</a></p>")}
      {qa("Something else?", f"<p><a href='{GH}/issues'>Tell us about it on GitHub</a>. Apps where the highlight doesn’t show on the text are especially useful to hear about.</p>")}
    </div>
  </section>

  <section id="uninstall">
    <h2>Uninstalling</h2>
    <p>Open Voisynk’s Settings, go to General, and click <strong>Uninstall…</strong> at the bottom. It asks once, then removes Voisynk, its voice, its settings and its two permissions, and moves the app to the Bin.</p>
    <p>Already deleted the app? Paste this into Terminal to remove everything it left behind:</p>
    {path("curl -fsSL https://github.com/devwalex/voisynk/releases/latest/download/uninstall.sh | bash").replace('class="path"', 'class="path cmd"')}
    <p>It runs the same uninstall as the button.</p>
  </section>
</div>
</div>'''

# ------------------------------------------------------------------ What's new
cl_body = head("What’s new", "Every version of Voisynk, newest first. Voisynk shows the same notes in Settings → Updates before it installs one.",
               f'<div class="meta"><span class="chip"><span class="dot"></span>Latest: 0.1.0</span><a class="chip" href="{GH}/releases" style="text-decoration:none">Releases on GitHub{ARR}</a></div>') + f'''
<div class="wrap" style="padding-top:56px;padding-bottom:clamp(80px,10vw,140px)">
  <div class="releases">
    <article class="release" id="v0.1.0">
      <div class="when"><span class="v">0.1.0</span><div class="date"><span class="todo">date on release</span></div><span class="tag">First release</span></div>
      <div class="rcard">
        <h2>Voisynk, version 0.1.0</h2>
        <p>The first version.</p>
        <ul>
          <li>Read any text on your Mac aloud, with each word highlighted as it’s spoken: a selection (⌥Space), a pick from the screen (⌥⇧Space), the clipboard, or a text file.</li>
          <li>Kokoro voices, run on your Mac: nothing you read leaves it.</li>
          <li>Updates install themselves: Voisynk checks for a new version at launch and every 6 hours, and asks before updating.</li>
        </ul>
        <div class="foot2"><a href="{DMG}">Download 0.1.0</a><a href="{GH}/releases/tag/v0.1.0">Release on GitHub{ARR}</a></div>
      </div>
    </article>
  </div>
  <div class="upd">
    <div><h3>You don’t need to come back here</h3><p>Voisynk checks for a new version when it opens and every 6 hours. When there is one, it shows these notes and asks before installing. Turn checking off in Settings → Updates.</p></div>
    <div class="setwin" style="margin:0">
      <div class="bar"><span class="lights"><i></i><i></i><i></i></span>Updates</div>
      <div class="pane on" style="padding:14px"><div class="grp">
        <div class="row"><span>Voisynk 0.1.0</span></div>
        <div class="row"><span>Check for updates automatically</span><span class="sw on" id="autosw"></span></div>
        <div class="row"><span>Voisynk is up to date</span><span class="sel">Check now</span></div>
      </div></div>
    </div>
  </div>
</div>'''

# ------------------------------------------------------------------ Privacy
pv_items = [("short", "The short version"), ("stays", "What stays on your computer"), ("online", "When Voisynk goes online"), ("reports", "Problem reports"), ("permissions", "Permissions"), ("website", "This website"), ("changes", "Changes and questions")]
ICON_DL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7 10.5 5 5 5-5"/><path d="M5 20h14"/></svg>'
ICON_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>'
ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4z"/></svg>'
pv_body = head("Privacy", "Voisynk sends nothing about you or what you read. This page says exactly when it goes online, and what goes with it.",
               '<div class="meta"><span class="chip">Last updated: 3 December 2026</span></div>') + f'''
<div class="wrap doc">
{toc(pv_items)}
<div class="prose">
  <section id="short" class="short">
    <h2>The short version</h2>
    <ul>
      <li>{CHECK}No account, and no sign-up</li>
      <li>{CHECK}No tracking or analytics in the app</li>
      <li>{CHECK}The voice runs on your computer</li>
      <li>{CHECK}What you read is never sent anywhere</li>
      <li>{CHECK}Reports are sent only when you click Send</li>
      <li>{CHECK}Open source: anyone can check this</li>
    </ul>
  </section>

  <section id="stays">
    <h2>What stays on your computer</h2>
    <p>Everything you read, the voice that reads it, your settings, and the app’s log all stay on your computer. The voice runs on it, not on a server, so Voisynk works offline once setup is done.</p>
    <p>The log helps when something goes wrong. It stays in your Library folder, and nothing reads it but you, unless you choose to send a problem report.</p>
  </section>

  <section id="online">
    <h2>When Voisynk goes online</h2>
    <p>Only these three times, and never with what you read.</p>
    <ul class="trips">
      <li><span class="i">{ICON_DL}</span><div><b>Once, during setup, to download the voice</b><p>About 600 MB: the Kokoro voice from Hugging Face, and the speech engine’s parts from GitHub and the Python Package Index.</p><small>Those sites see your IP address and the files asked for, as with any download.</small></div></li>
      <li><span class="i">{ICON_UP}</span><div><b>To check for a new version</b><p>At launch and every 6 hours, Voisynk asks GitHub for the latest version number. It asks before installing anything.</p><small>Turn it off in Settings → Updates.</small></div></li>
      <li><span class="i">{ICON_SEND}</span><div><b>When you send a problem report</b><p>Only when you click Send, after you’ve seen what’s in it. <a href="#reports">What a report holds</a></p><small>Reports go to Sentry, the service we use to collect them.</small></div></li>
    </ul>
  </section>

  <section id="reports">
    <h2>Problem reports</h2>
    <p>When Voisynk shows an error, it offers <strong>Report this problem</strong>. The report window shows everything that would be sent, and you can add a note. Nothing is sent unless you click Send.</p>
    <p>A report holds:</p>
    <div class="holds"><span>The error message</span><span>Up to 80 lines of the log before it</span><span>Voisynk and macOS versions</span><span>Your Mac’s model and chip</span><span>Your note, if you write one</span></div>
    <p style="margin-top:16px">It never holds what you read: in the log lines, anything you read is replaced with <code>[text]</code> before you see the report.</p>
    <div class="holds"><span class="no">What you read</span><span class="no">Your name or email</span><span class="no">An account</span></div>
  </section>

  <section id="permissions">
    <h2>Permissions</h2>
    <p><strong>Accessibility</strong> lets Voisynk read the text you select and highlight the words where you’re reading. <strong>Screen Recording</strong> lets it read text you pick off the screen. Nothing is recorded or kept: it looks once at the part you pick.</p>
    <p>You can turn either off at any time in System Settings → Privacy &amp; Security.</p>
  </section>

  <section id="website">
    <h2>This website</h2>
    <ul>
      <li>No cookies, no analytics, and no tracking.</li>
      <li>The demo video loads from YouTube only when you press play. From then, YouTube’s own privacy policy applies.</li>
      <li>Downloads come from GitHub.</li>
      <li>The site is hosted by <span class="todo">host to confirm</span>, which keeps standard server logs.</li>
    </ul>
  </section>

  <section id="changes">
    <h2>Changes and questions</h2>
    <p>If any of this changes, this page and <a href="changelog.html">What’s new</a> will say so, with the date at the top.</p>
    <p>Questions? <a href="{GH}/issues">Ask on GitHub</a>. Voisynk is open source, so you can also <a href="{GH}">read the code</a> and check every word here.</p>
  </section>
</div>
</div>'''

# ------------------------------------------------------------------ Not found
nf_body = f'''<section class="lost"><div>
  <p class="code">404 · Page not found</p>
  <h1 id="lost-line">We read every page, but this <span class="gap" id="gap" aria-label="missing word"></span> isn’t here.</h1>
  <p>The link may be old, or the address may have a typo.</p>
  <div class="buttons"><a class="btn btn-dark" href="index.html">Go to the home page</a><a class="btn btn-line" href="help.html">Open Help</a></div>
  <div class="links"><a href="index.html#features">Features</a><a href="changelog.html">What’s new</a><a href="privacy.html">Privacy</a><a href="{DMG}">Download</a></div>
</div></section>'''

pages = [
    ("help.html", "Help · Voisynk", "How to install, use and set up Voisynk, and what to do if something goes wrong.", help_body, "help"),
    ("changelog.html", "What’s new · Voisynk", "Every version of Voisynk and what changed.", cl_body, "changelog"),
    ("privacy.html", "Privacy · Voisynk", "Voisynk sends nothing about you or what you read.", pv_body, "privacy"),
    ("404.html", "Page not found · Voisynk", "This page isn’t here.", nf_body, "404"),
]
for fn, t, d, b, c in pages:
    html = page(fn, t, d, b, c).replace("{FOOTER}", FOOTER)
    open(f"{OUT}/{fn}", "w").write(html)
print("built", [p[0] for p in pages])
