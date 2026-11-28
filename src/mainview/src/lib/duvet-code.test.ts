import { describe, expect, test } from "bun:test";
import qrcodeGenerator from "qrcode-generator";
import {
	AVATAR,
	CLEARING,
	GRADIENT,
	MODULES,
	QUIET,
	SIDE,
	VERSION,
	codeText,
	inClearing,
	inFinder,
	layout,
	shape,
} from "./duvet-code";

// A person's Duvet code: their user ID, which a friend's phone scans to find them (mobile's lib/duvet_code.dart draws
// and reads the same code).
const ID = "01a1568a-f979-7cfb-b09c-1087b3443a99";
const IDS = [
	ID,
	"0194f6c2-8b1e-7d3a-9c4f-5e6a7b8c9d0e",
	"ffffffff-ffff-7fff-bfff-ffffffffffff",
	"00000000-0000-7000-8000-000000000000",
];

const every = (fn: (row: number, col: number) => void) => {
	for (let row = 0; row < MODULES; row++) for (let col = 0; col < MODULES; col++) fn(row, col);
};

describe("a Duvet code", () => {
	test("holds the user's ID and nothing else, in upper case", () => {
		expect(codeText(ID)).toBe("01A1568A-F979-7CFB-B09C-1087B3443A99");
	});

	// Upper case is QR's alphanumeric mode, which keeps the code at version 4 (33 modules) at error correction H, the
	// level that leaves room for the avatar. The lower case, in byte mode, would take version 5.
	test("is version 4 at error correction H, where the ID's lower case would take version 5", () => {
		const fitted = qrcodeGenerator(0, "H");
		fitted.addData(codeText(ID), "Alphanumeric");
		fitted.make();
		expect(fitted.getModuleCount()).toBe(MODULES);
		expect(MODULES).toBe(17 + 4 * VERSION);
		const lower = qrcodeGenerator(0, "H");
		lower.addData(ID, "Byte");
		lower.make();
		expect(lower.getModuleCount()).toBe(MODULES + 4);
	});

	test("is the code of the ID, module for module", () => {
		const code = qrcodeGenerator(VERSION, "H");
		code.addData(codeText(ID), "Alphanumeric");
		code.make();
		const { isDark } = layout(ID);
		every((row, col) => expect(isDark(row, col)).toBe(code.isDark(row, col)));
	});

	// The modules of ID's code, a row each, in hex: the same in mobile's test/duvet_code_test.dart, as both apps draw
	// one code (qrcode-generator here, the qr package there).
	test("is the code the phone draws, module for module", () => {
		const { isDark } = layout(ID);
		const rows: string[] = [];
		for (let row = 0; row < MODULES; row++) {
			let bits = "";
			for (let col = 0; col < MODULES; col++) bits += isDark(row, col) ? "1" : "0";
			rows.push(BigInt(`0b${bits}`).toString(16));
		}
		expect(rows.join(",")).toBe(
			"1fccd587f,104184b41,1746ff75d,174b6cd5d,17577d75d,10435ee41,1fd55557f,1b8e500,67222fd0,1a343adeb,126c08312," +
				"161ca10f3,d6f1fbc2,12b57c609,efd1f0fa,24a0925,1a77b0bc1,1f64022,b41b62d7,1d94a2028,11637ef49,10bf4d131,6da3c739," +
				"fadb9416,10d02c9f1,136fb15,1fde4195b,104db011b,1746af7fd,175d27c5c,1758dce30,10404ceb4,1fc7561d2",
		);
	});

	test("draws every dark module of its data in one run of its row, and nothing else", () => {
		for (const id of IDS) {
			const { isDark, drawn, runs } = layout(id);
			const covered = new Set<string>();
			for (const run of runs) {
				expect(run.from).toBeLessThanOrEqual(run.to);
				for (let col = run.from; col <= run.to; col++) {
					const key = `${run.row},${col}`;
					expect(covered.has(key)).toBe(false);
					covered.add(key);
				}
				// A run is as long as its row's dark modules go.
				expect(drawn(run.row, run.from - 1)).toBe(false);
				expect(drawn(run.row, run.to + 1)).toBe(false);
			}
			every((row, col) => {
				const data = isDark(row, col) && !inFinder(row, col) && !inClearing(row, col);
				expect(drawn(row, col)).toBe(data);
				expect(covered.has(`${row},${col}`)).toBe(data);
			});
		}
	});

	test("rounds a run's corner where nothing is drawn above or below it, so modules flow into one another", () => {
		const { drawn, runs } = layout(ID);
		for (const { row, from, to, round } of runs) {
			expect(round.topLeft).toBe(!drawn(row - 1, from));
			expect(round.topRight).toBe(!drawn(row - 1, to));
			expect(round.bottomRight).toBe(!drawn(row + 1, to));
			expect(round.bottomLeft).toBe(!drawn(row + 1, from));
		}
	});

	test("fills a light module's corner only where three drawn modules meet round it", () => {
		const { isDark, drawn, fillets } = layout(ID);
		expect(fillets.length).toBeGreaterThan(0);
		const step = { topLeft: [-1, -1], topRight: [-1, 1], bottomRight: [1, 1], bottomLeft: [1, -1] } as const;
		for (const { row, col, corner } of fillets) {
			expect(isDark(row, col) || inFinder(row, col) || inClearing(row, col)).toBe(false);
			const [dRow, dCol] = step[corner];
			expect([drawn(row + dRow, col), drawn(row, col + dCol), drawn(row + dRow, col + dCol)]).toEqual([
				true,
				true,
				true,
			]);
		}
	});

	// The clearing takes modules a scanner can do without at H, never the ones it finds the code by.
	test("clears a circle in the centre for the avatar, clear of the timing and alignment patterns", () => {
		let cleared = 0;
		every((row, col) => {
			if (!inClearing(row, col)) return;
			cleared++;
			expect(row === 6 || col === 6).toBe(false);
			expect(row >= 24 && row <= 28 && col >= 24 && col <= 28).toBe(false);
			expect(inFinder(row, col)).toBe(false);
		});
		// Under a tenth of the code's 1,089 modules: H corrects up to 30% of its words.
		expect(cleared).toBeLessThan(MODULES * MODULES * 0.1);
		const { avatar } = shape(ID);
		expect(avatar).toEqual({ cx: SIDE / 2, cy: SIDE / 2, r: AVATAR });
		// The avatar leaves at least half a module between itself and the nearest module drawn round it.
		expect(CLEARING - 0.5 - AVATAR).toBeGreaterThanOrEqual(0.5);
	});

	test("is drawn in a square of the code and its quiet zone, as one path", () => {
		const { path } = shape(ID);
		expect(SIDE).toBe(MODULES + 2 * QUIET);
		expect(path.startsWith("M")).toBe(true);
		const numbers = path.match(/-?\d+(\.\d+)?/g)!.map(Number);
		expect(Math.min(...numbers)).toBeGreaterThanOrEqual(0);
		expect(Math.max(...numbers)).toBeLessThanOrEqual(SIDE);
		// Each eye is a ring, its hole drawn the other way round, and a pupil.
		expect(path.match(/A2\.4 2\.4 0 0 1/g)).toHaveLength(3 * 4);
		expect(path.match(/A1\.6 1\.6 0 0 0/g)).toHaveLength(3 * 4);
		expect(path.match(/A1\.1 1\.1 0 0 1/g)).toHaveLength(3 * 4);
	});

	test("is filled from Duvet's violet to its cobalt and azure, each dark enough on white for a scanner", () => {
		expect(GRADIENT.map((stop) => stop.color)).toEqual(["#6a58d6", "#2f4cff", "#0b6fe8"]);
		const luminance = (hex: string) => {
			const [r, g, b] = [1, 3, 5].map((at) => {
				const c = parseInt(hex.slice(at, at + 2), 16) / 255;
				return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
		};
		for (const { color } of GRADIENT) expect(1.05 / (luminance(color) + 0.05)).toBeGreaterThan(4.5);
	});
});
