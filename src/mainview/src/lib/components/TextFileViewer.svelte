<script lang="ts">
	import TextFilePreview from "$lib/components/TextFilePreview.svelte";
	import { textFileRequest } from "$lib/stores.svelte";
	import type { TextFile } from "$lib/text-preview";

	// The preview of a message's text file, one for the app, as its card asks for it (textFileRequest): a preview of the
	// message's own would close with its row, which goes as its list is cut or drawn again.
	let open = $state(false);
	let file = $state.raw<TextFile | null>(null);

	$effect(() => {
		const asked = $textFileRequest;
		if (!asked) return;
		textFileRequest.set(null);
		file = asked;
		open = true;
	});
</script>

<TextFilePreview bind:open {file} />
