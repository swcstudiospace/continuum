// Origin: mission-unpromptable app (W4) — the Lynx element mapping.
//
// The app's screens are written once against the small element set
// below. The web shell (main.tsx) renders them with react-dom; the
// Lynx shell renders the same components with @lynx-js/react, whose
// intrinsic elements are the native ones in the right column
// (ARCHITECTURE.md §1.3: native elements only, no DOM).
//
//   app element   web (react-dom)   Lynx (ReactLynx)
//   -----------   ---------------   ----------------
//   View          <div>             <view>
//   Text          <span>            <text>
//   Pressable     <button>          <view bindtap>
//   ScrollView    <div overflow>    <scroll-view>
//   TextInput     <input>           <input>
//
// Only this file and the entry point differ between shells; screens,
// state (useFlueAgent) and the replay model are shared. The screens
// render through this map for the interactive elements (View,
// Pressable, TextInput — see PlayScreen in App.tsx); static text
// markup stays plain HTML in the web shell and is the part the Lynx
// shell's renderer maps at its entry point.

// W4 usage: PlayScreen renders through View, Pressable and TextInput.
// Text and ScrollView are mapped for the Lynx shell's entry point,
// which is remainder R-1 — the web shell's static text markup is
// plain HTML, and the Lynx renderer maps it at its entry point, not
// here. The map is the contract for interactive elements today.
export const elements = {
	View: 'div',
	Text: 'span',
	Pressable: 'button',
	ScrollView: 'div',
	TextInput: 'input',
} as const;

export type AppElement = keyof typeof elements;
