export const communityForm =
	'https://forms.monday.com/forms/0cdeabaf0fa57d6cecfc5ed0f2767e39?r=use1';
export function isCommunityEvent(event: { source: string; record: Record<string, unknown> }) {
	return event.source === 'community' || event.record.communityLed === true;
}

export const votesPath = '/?view=colab&tab=resources#votes';
export function votePath(id: string) {
	return '/?view=colab&tab=resources&motion=' + encodeURIComponent(id) + '#votes';
}
