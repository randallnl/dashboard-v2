export const communityForm = 'https://wkf.ms/4aSHDGu';
export const votesPath = '/?view=colab&tab=resources#votes';
export function votePath(id: string) {
	return '/?view=colab&tab=resources&motion=' + encodeURIComponent(id) + '#votes';
}
