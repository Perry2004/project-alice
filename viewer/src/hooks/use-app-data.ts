import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import {
	deleteRun,
	deleteWorld,
	fetchConfig,
	fetchRunDetail,
	fetchRuns,
	fetchWorldDetail,
	fetchWorlds,
} from '@/lib/api';
import type { AppMode } from '@/lib/store';

interface DeleteMutationsParams {
	runs: Awaited<ReturnType<typeof fetchRuns>>['runs'];
	worlds: Awaited<ReturnType<typeof fetchWorlds>>['worlds'];
	selectedRunId: string | null;
	setSelectedRunId: (id: string | null) => void;
	selectedWorldName: string | null;
	setSelectedWorldName: (name: string | null) => void;
	worldFilter: string | null;
	setWorldFilter: (world: string | null) => void;
	onRunDeleted: () => void;
	onWorldDeleted: () => void;
}

function useDeleteMutations(params: DeleteMutationsParams) {
	const queryClient = useQueryClient();

	const deleteRunMutation = useMutation({
		mutationFn: (runId: string) => deleteRun(runId),
		onSuccess: (_data, deletedId) => {
			queryClient.setQueryData<Awaited<ReturnType<typeof fetchRuns>>>(
				['runs'],
				(prev) =>
					prev
						? { ...prev, runs: prev.runs.filter((r) => r.id !== deletedId) }
						: prev,
			);
			params.onRunDeleted();
			if (params.selectedRunId === deletedId) {
				const next = params.runs.find((r) => r.id !== deletedId);
				params.setSelectedRunId(next?.id ?? null);
			}
			queryClient.removeQueries({ queryKey: ['run', deletedId] });
			void queryClient.invalidateQueries({ queryKey: ['runs'] });
		},
	});

	const deleteWorldMutation = useMutation({
		mutationFn: (worldName: string) => deleteWorld(worldName),
		onSuccess: (_data, deletedName) => {
			queryClient.setQueryData<Awaited<ReturnType<typeof fetchWorlds>>>(
				['worlds'],
				(prev) =>
					prev
						? {
								...prev,
								worlds: prev.worlds.filter((w) => w.name !== deletedName),
							}
						: prev,
			);
			queryClient.setQueryData<Awaited<ReturnType<typeof fetchRuns>>>(
				['runs'],
				(prev) =>
					prev
						? {
								...prev,
								runs: prev.runs.filter((r) => r.world !== deletedName),
							}
						: prev,
			);
			params.onWorldDeleted();
			if (params.selectedWorldName === deletedName) {
				const next = params.worlds.find((w) => w.name !== deletedName);
				params.setSelectedWorldName(next?.name ?? null);
			}
			if (params.worldFilter === deletedName) params.setWorldFilter(null);
			queryClient.removeQueries({ queryKey: ['world', deletedName] });
			void queryClient.invalidateQueries({ queryKey: ['worlds'] });
			void queryClient.invalidateQueries({ queryKey: ['runs'] });
		},
	});

	return { deleteRunMutation, deleteWorldMutation };
}

export function useAppData(params: {
	mode: AppMode;
	selectedRunId: string | null;
	setSelectedRunId: (id: string | null) => void;
	selectedWorldName: string | null;
	setSelectedWorldName: (name: string | null) => void;
	worldFilter: string | null;
	setWorldFilter: (world: string | null) => void;
	onRunDeleted: () => void;
	onWorldDeleted: () => void;
}) {
	const {
		mode,
		selectedRunId,
		setSelectedRunId,
		selectedWorldName,
		setSelectedWorldName,
		worldFilter,
		setWorldFilter,
		onRunDeleted,
		onWorldDeleted,
	} = params;
	const queryClient = useQueryClient();

	const configQuery = useQuery({
		queryKey: ['config'],
		queryFn: fetchConfig,
	});

	const runsQuery = useQuery({
		queryKey: ['runs'],
		queryFn: fetchRuns,
		refetchInterval: (query) => {
			const status = query.state.data?.activeRun?.status;
			return status && status !== 'ended' ? 3_000 : 15_000;
		},
	});

	const worldsQuery = useQuery({
		queryKey: ['worlds'],
		queryFn: fetchWorlds,
		refetchInterval: (query) =>
			query.state.data?.activeEnchant?.status === 'running' ? 3_000 : 15_000,
	});

	const runs = runsQuery.data?.runs ?? [];
	const activeRun = runsQuery.data?.activeRun ?? null;
	const worlds = worldsQuery.data?.worlds ?? [];
	const activeEnchant = worldsQuery.data?.activeEnchant ?? null;

	useEffect(() => {
		if (runsQuery.isPending) return;
		if (runs.length === 0) {
			if (selectedRunId !== null) setSelectedRunId(null);
			return;
		}
		if (!selectedRunId || !runs.some((r) => r.id === selectedRunId)) {
			setSelectedRunId(runs[0]?.id ?? null);
		}
	}, [selectedRunId, runs, runsQuery.isPending, setSelectedRunId]);

	useEffect(() => {
		if (worldsQuery.isPending) return;
		if (worlds.length === 0) {
			if (selectedWorldName !== null) setSelectedWorldName(null);
			return;
		}
		if (
			!selectedWorldName ||
			!worlds.some((w) => w.name === selectedWorldName)
		) {
			setSelectedWorldName(worlds[0]?.name ?? null);
		}
	}, [selectedWorldName, worlds, worldsQuery.isPending, setSelectedWorldName]);

	const isSelectedRunStreaming =
		activeRun?.runId === selectedRunId && activeRun.status === 'running';

	const runDetailQuery = useQuery({
		queryKey: ['run', selectedRunId],
		queryFn: () => fetchRunDetail(selectedRunId ?? ''),
		enabled: mode === 'runs' && Boolean(selectedRunId),
		refetchOnWindowFocus: !isSelectedRunStreaming,
		refetchInterval: isSelectedRunStreaming ? false : 30_000,
	});

	const worldDetailQuery = useQuery({
		queryKey: ['world', selectedWorldName],
		queryFn: () => fetchWorldDetail(selectedWorldName ?? ''),
		enabled: mode === 'worlds' && Boolean(selectedWorldName),
		refetchInterval:
			activeEnchant?.world === selectedWorldName &&
			activeEnchant.status === 'running'
				? false
				: 30_000,
	});

	const selectedRunIdRef = useRef(selectedRunId);
	const selectedWorldNameRef = useRef(selectedWorldName);
	selectedRunIdRef.current = selectedRunId;
	selectedWorldNameRef.current = selectedWorldName;

	useEffect(() => {
		const es = new EventSource('/api/events');
		es.onmessage = (e) => {
			try {
				const data = JSON.parse(e.data) as { type?: string };
				if (data.type === 'worlds_changed') {
					void queryClient.invalidateQueries({ queryKey: ['worlds'] });
					if (selectedWorldNameRef.current) {
						void queryClient.invalidateQueries({
							queryKey: ['world', selectedWorldNameRef.current],
						});
					}
				} else if (data.type === 'runs_changed') {
					void queryClient.invalidateQueries({ queryKey: ['runs'] });
					if (selectedRunIdRef.current) {
						void queryClient.invalidateQueries({
							queryKey: ['run', selectedRunIdRef.current],
						});
					}
				}
			} catch {
				// Ignore malformed frames
			}
		};
		return () => {
			es.close();
		};
	}, [queryClient]);

	const handleReload = useCallback(() => {
		void queryClient.invalidateQueries({ queryKey: ['runs'] });
		void queryClient.invalidateQueries({ queryKey: ['worlds'] });
		void queryClient.invalidateQueries({ queryKey: ['config'] });
		if (selectedRunId) {
			void queryClient.invalidateQueries({ queryKey: ['run', selectedRunId] });
		}
		if (selectedWorldName) {
			void queryClient.invalidateQueries({
				queryKey: ['world', selectedWorldName],
			});
		}
	}, [queryClient, selectedRunId, selectedWorldName]);

	const handleRunUpdated = useCallback(() => {
		void queryClient.invalidateQueries({ queryKey: ['runs'] });
		if (selectedRunId) {
			void queryClient.invalidateQueries({ queryKey: ['run', selectedRunId] });
		}
	}, [queryClient, selectedRunId]);

	const handleWorldUpdated = useCallback(() => {
		void queryClient.invalidateQueries({ queryKey: ['worlds'] });
		if (selectedWorldName) {
			void queryClient.invalidateQueries({
				queryKey: ['world', selectedWorldName],
			});
		}
	}, [queryClient, selectedWorldName]);

	const { deleteRunMutation, deleteWorldMutation } = useDeleteMutations({
		runs,
		worlds,
		selectedRunId,
		setSelectedRunId,
		selectedWorldName,
		setSelectedWorldName,
		worldFilter,
		setWorldFilter,
		onRunDeleted,
		onWorldDeleted,
	});

	const activeRunForView =
		activeRun?.runId === selectedRunId
			? activeRun
			: runsQuery.data === undefined
				? (runDetailQuery.data?.activeRun ?? null)
				: null;

	const activeError =
		(runsQuery.error instanceof Error ? runsQuery.error.message : null) ??
		(worldsQuery.error instanceof Error ? worldsQuery.error.message : null) ??
		(mode === 'runs' && runDetailQuery.error instanceof Error
			? runDetailQuery.error.message
			: null) ??
		(mode === 'worlds' && worldDetailQuery.error instanceof Error
			? worldDetailQuery.error.message
			: null);

	return {
		config: configQuery.data,
		runs,
		activeRun,
		worlds,
		activeEnchant,
		activeTrace: runDetailQuery.data?.trace ?? null,
		activeRunForView,
		activeWorld: worldDetailQuery.data ?? null,
		listLoading: runsQuery.isFetching || worldsQuery.isFetching,
		detailLoading:
			(mode === 'runs' && runDetailQuery.isPending && Boolean(selectedRunId)) ||
			(mode === 'worlds' &&
				worldDetailQuery.isPending &&
				Boolean(selectedWorldName)),
		activeError,
		handleReload,
		handleRunUpdated,
		handleWorldUpdated,
		deleteRunMutation,
		deleteWorldMutation,
	};
}
