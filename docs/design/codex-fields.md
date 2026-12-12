# Codex 0.177.1 field index

Top-level keys, including optional and experimental fields. See [replay notes](codex-chat.md) for version, nested types and persistence filters. RPC envelopes carry method and params, requests also carry id. Variant tags are in the left column.

## ResponseItem

| Variant | Fields |
| --- | --- |
| `additional_tools` | id, role, tools |
| `message` | content, encrypted_content, id, internal_chat_message_metadata_passthrough, phase, role, status |
| `agent_message` | author, content, id, internal_chat_message_metadata_passthrough, recipient |
| `reasoning` | content, encrypted_content, id, internal_chat_message_metadata_passthrough, summary |
| `local_shell_call` | action, call_id, encrypted_content, id, internal_chat_message_metadata_passthrough, status |
| `function_call` | arguments, call_id, encrypted_content, encrypted_function_args, id, internal_chat_message_metadata_passthrough, name, namespace, status |
| `tool_search_call` | arguments, call_id, encrypted_content, execution, id, internal_chat_message_metadata_passthrough, status |
| `function_call_output` | call_id, id, internal_chat_message_metadata_passthrough, name, namespace, output |
| `custom_tool_call` | call_id, encrypted_content, id, input, internal_chat_message_metadata_passthrough, name, namespace, status |
| `custom_tool_call_output` | call_id, id, internal_chat_message_metadata_passthrough, name, output |
| `tool_search_output` | call_id, execution, id, internal_chat_message_metadata_passthrough, status, tools |
| `web_search_call` | action, encrypted_content, id, internal_chat_message_metadata_passthrough, status |
| `image_generation_call` | encrypted_content, id, internal_chat_message_metadata_passthrough, result, revised_prompt, status |
| `compaction` | encrypted_content, id, internal_chat_message_metadata_passthrough |
| `configuration_update` | reasoning |
| `compaction_trigger` | — |
| `context_compaction` | encrypted_content, id, internal_chat_message_metadata_passthrough |
| `other` | — |

## ThreadItem

| Variant | Fields |
| --- | --- |
| `userMessage` | clientId, content, id |
| `hookPrompt` | fragments, id |
| `agentMessage` | delivery, id, memoryCitation, moderation, phase, questions, text |
| `functionCallOutput` | id, name, namespace, output |
| `plan` | id, text |
| `reasoning` | content, id, summary |
| `commandExecution` | aggregatedOutput, command, commandActions, cwd, durationMs, exitCode, id, pluginId, processId, scriptPath, source, status |
| `fileChange` | changes, id, status |
| `mcpToolCall` | appContext, arguments, durationMs, environmentId, error, id, mcpAppResourceUri, mcpAppUi, pluginId, readOnlyHint, result, server, status, tool |
| `dynamicToolCall` | arguments, contentItems, durationMs, id, namespace, status, success, tool |
| `collabAgentToolCall` | agentsStates, id, model, prompt, reasoningEffort, receiverThreadIds, senderThreadId, status, tool |
| `subAgentActivity` | agentPath, agentThreadId, id, kind, model, reasoningEffort |
| `webSearch` | action, id, query, results |
| `imageView` | id, path |
| `sleep` | durationMs, id |
| `imageGeneration` | failure, generationId, id, imageMetadata, inputImages, revisedPrompt, savedPath, status, transparentBackground |
| `enteredReviewMode` | id, review |
| `exitedReviewMode` | id, review |
| `contextCompaction` | id |

## ServerNotification

| Variant | Fields |
| --- | --- |
| `error` | error, threadId, turnId, willRetry |
| `thread/started` | thread |
| `thread/status/changed` | status, threadId |
| `thread/readState/changed` | readState, threadId |
| `thread/archived` | threadId |
| `thread/deleted` | threadId |
| `thread/unarchived` | threadId |
| `thread/closed` | threadId |
| `thread/reverted` | threadId |
| `skills/changed` | — |
| `thread/name/updated` | threadId, threadName |
| `thread/section/changed` | sectionId, threadId |
| `thread/attachment/updated` | attachmentId, attachmentType, identityKey, operation, threadId |
| `thread/goal/updated` | goal, threadId, turnId |
| `thread/prediction/updated` | result, sourceTurnId, threadId |
| `thread/goal/cleared` | threadId |
| `thread/queue/changed` | threadId |
| `project/changed` | changeType, projectId |
| `thread/project/updated` | projectId, threadId |
| `thread/environment/connected` | environmentId, threadId |
| `thread/environment/disconnected` | environmentId, threadId |
| `thread/settings/updated` | threadId, threadSettings |
| `thread/tokenUsage/updated` | threadId, tokenUsage, turnId |
| `thread/sample/textDelta` | delta, requestId |
| `turn/started` | threadId, turn |
| `hook/started` | run, threadId, turnId |
| `turn/completed` | threadId, turn |
| `hook/completed` | run, threadId, turnId |
| `turn/diff/updated` | diff, threadId, turnId |
| `turn/plan/updated` | explanation, plan, threadId, turnId |
| `item/started` | item, startedAtMs, threadId, turnId |
| `item/autoApprovalReview/started` | action, review, reviewId, startedAtMs, targetItemId, threadId, turnId |
| `item/autoApprovalReview/completed` | action, completedAtMs, decisionSource, review, reviewId, startedAtMs, targetItemId, threadId, turnId |
| `autoApprovalReview/strictReviewRequired` | startedAtMs, threadId, turnId |
| `item/completed` | completedAtMs, contentTokenCount, item, threadId, turnId |
| `item/agentMessage/delta` | delta, itemId, threadId, turnId |
| `item/plan/delta` | delta, itemId, threadId, turnId |
| `command/exec/outputDelta` | capReached, deltaBase64, processId, stream |
| `process/outputDelta` | capReached, deltaBase64, processHandle, stream |
| `thread/search/partial` | data, requestId |
| `process/exited` | exitCode, outputDrainTimedOut, processHandle, stderr, stderrCapReached, stdout, stdoutCapReached |
| `item/commandExecution/outputDelta` | delta, itemId, threadId, turnId |
| `item/commandExecution/terminalInteraction` | itemId, processId, stdin, threadId, turnId |
| `item/fileChange/outputDelta` | delta, itemId, threadId, turnId |
| `item/fileChange/patchUpdated` | changes, itemId, threadId, turnId |
| `serverRequest/resolved` | requestId, threadId |
| `item/mcpToolCall/progress` | itemId, message, threadId, turnId |
| `mcpServer/oauthLogin/completed` | error, loginId, name, success, threadId |
| `mcpServer/startupStatus/updated` | durationMs, environmentId, error, failureReason, name, status, threadId |
| `mcpServer/event/stream/notification` | notification, subscriptionId |
| `account/updated` | authMode, planType, reason |
| `account/gatewayOAuth/changed` | authUrl, error, loginId, providerId, status |
| `account/rateLimits/updated` | rateLimits |
| `app/list/updated` | data |
| `remoteControl/status/changed` | environmentId, installationId, serverName, status |
| `externalAgentConfig/import/progress` | importId, itemTypeResults |
| `externalAgentConfig/import/completed` | importId, itemTypeResults |
| `fs/changed` | changedPaths, watchId |
| `item/reasoning/summaryTextDelta` | delta, itemId, summaryIndex, threadId, turnId |
| `item/reasoning/summaryPartAdded` | itemId, summaryIndex, threadId, turnId |
| `item/reasoning/textDelta` | contentIndex, delta, itemId, threadId, turnId |
| `thread/compacted` | threadId, turnId |
| `model/rerouted` | fromModel, reason, threadId, toModel, turnId |
| `model/verification` | threadId, turnId, verifications |
| `modelProvider/authRecoveryStarted` | message, provider, threadId, turnId |
| `modelProvider/authRecoveryCompleted` | message, provider, threadId, turnId |
| `turn/moderationMetadata` | metadata, threadId, turnId |
| `model/safetyBuffering/updated` | fasterModel, model, reasons, showBufferingUi, threadId, turnId, useCases |
| `warning` | message, threadId |
| `guardianWarning` | message, threadId |
| `deprecationNotice` | details, summary |
| `configWarning` | details, path, range, summary |
| `fuzzyFileSearch/sessionUpdated` | files, query, sessionId |
| `fuzzyFileSearch/sessionCompleted` | sessionId |
| `thread/realtime/started` | realtimeSessionId, threadId, version |
| `thread/realtime/itemAdded` | item, threadId |
| `thread/realtime/item/started` | item, threadId |
| `thread/realtime/item/transcript/delta` | delta, itemId, threadId |
| `thread/realtime/item/completed` | item, threadId |
| `thread/realtime/transcript/delta` | delta, role, threadId |
| `thread/realtime/transcript/done` | role, text, threadId |
| `thread/realtime/outputAudio/delta` | audio, threadId |
| `thread/realtime/sdp` | sdp, threadId |
| `thread/realtime/error` | message, threadId |
| `thread/realtime/closed` | reason, threadId |
| `windows/worldWritableWarning` | extraCount, failedScan, samplePaths |
| `windowsSandbox/setupCompleted` | error, mode, success |
| `account/login/completed` | error, loginId, onboardingEntrypoint, success |

## ServerRequest

| Variant | Fields |
| --- | --- |
| `item/commandExecution/requestApproval` | additionalPermissions, approvalId, availableDecisions, command, commandActions, cwd, environmentId, itemId, kind, networkApprovalContext, proposedExecpolicyAmendment, proposedNetworkPolicyAmendments, reason, startedAtMs, threadId, turnId |
| `item/fileChange/requestApproval` | grantRoot, itemId, reason, startedAtMs, threadId, turnId |
| `item/tool/requestUserInput` | autoResolutionMs, isBlocking, itemId, questions, threadId, turnId |
| `mcpServer/elicitation/request` | environmentId, serverName, threadId, turnId |
| `item/permissions/requestApproval` | cwd, environmentId, itemId, permissions, reason, startedAtMs, threadId, turnId |
| `item/tool/call` | arguments, callId, namespace, supportedResultFormat, threadId, tool, turnId |
| `account/chatgptAuthTokens/refresh` | previousAccountId, reason |
| `attestation/generate` | — |
| `applyPatchApproval` | callId, conversationId, fileChanges, grantRoot, reason |
| `execCommandApproval` | approvalId, callId, command, conversationId, cwd, parsedCmd, reason |

## ClientNotification

| Variant | Fields |
| --- | --- |
| `initialized` | — |

## ClientRequest

| Variant | Fields |
| --- | --- |
| `initialize` | capabilities, clientInfo |
| `server/diagnostics` | — |
| `userVerification/status` | — |
| `userVerification/enroll` | — |
| `userVerification/delete` | — |
| `userVerification/verify` | challenge, description, title |
| `userVerification/cancel` | requestId |
| `thread/start` | allowProviderModelFallback, approvalPolicy, approvalsReviewer, baseInstructions, config, cwd, daybreakEnabled, daybreakProgramPropagationEnrolled, developerInstructions, dynamicTools, environments, ephemeral, experimentalRawEvents, historyMode, mockExperimentalField, model, modelProvider, multiAgentMode, permissions, personality, projectId, runtimeWorkspaceRoots, sandbox, selectedCapabilityRoots, serviceName, serviceTier, sessionStartSource, threadSource, useSearchMcp |
| `thread/resume` | approvalPolicy, approvalsReviewer, baseInstructions, config, cwd, developerInstructions, excludeTurns, history, initialTurnsPage, model, modelProvider, path, permissions, personality, runtimeWorkspaceRoots, sandbox, serviceTier, threadId, useSearchMcp |
| `thread/fork` | approvalPolicy, approvalsReviewer, attachToSource, baseInstructions, beforeTurnId, config, cwd, deferGoalContinuation, developerInstructions, ephemeral, excludeTurns, experimentalDisablePredictionMcp, experimentalPredictionMode, lastTurnId, model, modelProvider, path, permissions, runtimeWorkspaceRoots, sandbox, serviceTier, threadId, threadSource, useSearchMcp |
| `thread/sample` | allowInProgressTurn, disableMcp, effort, expectedTurnId, interruptOnCancel, model, prompt, responsesapiClientMetadata, stream, threadId, threadSource, turnTrigger |
| `thread/sample/cancel` | requestId |
| `thread/archive` | threadId |
| `thread/delete` | savedSideChatIds, threadId |
| `thread/unsubscribe` | threadId |
| `thread/increment_elicitation` | threadId |
| `thread/decrement_elicitation` | threadId |
| `thread/name/set` | name, threadId |
| `thread/prediction/request` | sourceTurnId, threadId |
| `thread/goal/set` | objective, origin, status, threadId, tokenBudget |
| `thread/goal/get` | threadId |
| `thread/goal/clear` | origin, threadId |
| `thread/queue/add` | clientUserMessageId, input, responsesapiClientMetadata, threadId |
| `thread/queue/list` | cursor, limit, threadId |
| `thread/queue/update` | input, queuedSubmissionId, responsesapiClientMetadata, threadId |
| `thread/queue/delete` | queuedSubmissionId, threadId |
| `thread/queue/reorder` | queuedSubmissionIds, threadId |
| `thread/queue/start` | queuedSubmissionId, threadId |
| `thread/metadata/update` | daybreakEnabled, gitInfo, projectId, threadId |
| `thread/attachment/add` | attachmentType, identityKey, payload, threadId |
| `thread/attachment/list` | cursor, limit, threadId |
| `thread/attachmentOwner/list` | archived, attachmentType, cursor, identityKey, limit |
| `thread/attachment/remove` | attachmentType, identityKey, threadId |
| `thread/section/move` | beforeThreadId, sectionId, threadId |
| `thread/environment/attach` | cwd, environmentId, threadId, turnId |
| `thread/settings/update` | approvalPolicy, approvalsReviewer, collaborationMode, cwd, disabledPluginIds, effort, environments, model, multiAgentMode, permissions, personality, sandboxPolicy, serviceTier, summary, threadId |
| `thread/memoryMode/set` | mode, threadId |
| `thread/memory/read` | threadId |
| `memory/status` | minConsolidatedThreads |
| `memory/reset` | — |
| `rollout/compress` | — |
| `thread/unarchive` | threadId |
| `thread/compact/start` | threadId |
| `thread/shellCommand` | command, threadId, timeoutMs |
| `thread/approveGuardianDeniedAction` | event, threadId |
| `thread/backgroundTerminals/clean` | threadId |
| `thread/backgroundTerminals/list` | cursor, limit, threadId |
| `thread/backgroundTerminals/terminate` | processId, threadId |
| `thread/revert` | beforeTurnId, threadId |
| `thread/list` | ancestorThreadId, archived, attachedToThreadId, currentAccountOnly, cursor, cwd, excludedThreadIds, includeAttachedThreads, includedThreadIds, limit, modelProviders, originators, parentThreadId, projectId, searchTerm, sectionId, sortDirection, sortKey, sourceKinds, useStateDbOnly |
| `project/list` | cursor, limit, sortDirection, sortKey |
| `project/read` | projectId |
| `project/create` | idempotencyKey, metadata, name, roots |
| `project/import` | idempotencyKey, metadata, name, roots, threads |
| `project/update` | metadata, name, projectId, roots |
| `project/move` | beforeProjectId, projectId |
| `project/delete` | projectId |
| `threadSection/list` | cursor, limit |
| `threadSection/create` | appearance, name |
| `threadSection/update` | appearance, name, sectionId |
| `threadSection/delete` | sectionId |
| `thread/search` | archived, currentAccountOnly, cursor, includeAttachedThreads, limit, searchTerm, sortDirection, sortKey, sourceKinds |
| `thread/search/stream` | archived, currentAccountOnly, cursor, includeAttachedThreads, limit, searchTerm, sortDirection, sortKey, sourceKinds |
| `thread/search/cancel` | requestId |
| `thread/search/stream/cancel` | requestId |
| `thread/searchOccurrences` | cursor, limit, searchTerm, threadId |
| `thread/loaded/list` | cursor, limit |
| `thread/read` | includeTurns, threadId |
| `thread/readState/update` | expectedRevision, operation, threadId |
| `thread/turns/list` | cursor, itemsView, limit, sortDirection, threadId |
| `thread/metadata/list` | cursor, limit, threadId, turnId |
| `thread/items/list` | cursor, deferOutput, limit, sortDirection, threadId, turnId |
| `thread/items/read` | itemIds, threadId, turnId |
| `thread/guardianReview` | rootEvidence, threadId, toolCall |
| `thread/inject_items` | items, threadId |
| `thread/prepareApprovedPlan` | attachmentPath, markdown, threadId |
| `skills/list` | cwds, forceReload |
| `skills/extraRoots/set` | extraRoots |
| `hooks/list` | cwds, threadId |
| `marketplace/add` | refName, source, sparsePaths |
| `marketplace/remove` | marketplaceName |
| `marketplace/upgrade` | marketplaceName |
| `plugin/list` | cwds, forceRefetch, marketplaceKinds |
| `plugin/search` | cursor, cwds, limit, scope, searchTerm |
| `plugin/installed` | cwds, installSuggestionPluginNames |
| `plugin/reconcile` | reason |
| `plugin/read` | marketplacePath, pluginName, remoteMarketplaceName |
| `plugin/skill/read` | remoteMarketplaceName, remotePluginId, skillName |
| `plugin/share/save` | discoverability, pluginPath, remotePluginId, shareTargets |
| `plugin/share/updateTargets` | discoverability, remotePluginId, shareTargets |
| `plugin/share/list` | — |
| `plugin/share/checkout` | remotePluginId |
| `plugin/share/delete` | remotePluginId |
| `app/read` | appIds, includeTools, threadId |
| `app/list` | cursor, forceRefetch, limit, threadId |
| `app/installed` | forceRefresh, threadId |
| `fs/readFile` | path |
| `fs/writeFile` | dataBase64, path |
| `fs/createDirectory` | path, recursive |
| `fs/createUniqueDirectory` | path, resolveSymlinksThrough, subdirectories |
| `fs/getMetadata` | path |
| `fs/readDirectory` | path |
| `fs/remove` | force, path, recursive |
| `fs/copy` | destinationPath, recursive, sourcePath |
| `fs/watch` | path, watchId |
| `fs/unwatch` | watchId |
| `skills/config/write` | enabled, name, path |
| `plugin/install` | installAttemptId, marketplacePath, pluginName, remoteMarketplaceName |
| `plugin/uninstall` | pluginId |
| `turn/start` | additionalContext, approvalPolicy, approvalsReviewer, clientUserMessageId, collaborationMode, cwd, cyberAccessProgram, disabledPluginIds, effort, environments, input, model, multiAgentMode, outputSchema, parentTurnId, permissions, personality, responsesapiClientMetadata, responsesapiClientMetadataPatch, rootTurnId, runtimeWorkspaceRoots, sandboxPolicy, serviceTier, serviceTierForTurn, summary, threadId, toolOutput, turnTrigger |
| `turn/settings/update` | approvalsReviewer, effort, environments, model, serviceTier, summary, threadId, turnId |
| `turn/steer` | additionalContext, clientUserMessageId, expectedTurnId, input, responsesapiClientMetadata, responsesapiClientMetadataPatch, threadId |
| `turn/interrupt` | threadId, turnId |
| `thread/realtime/start` | backendReasoningStatus, clientManagedHandoffs, codexResponseHandoffChannelPrefixes, codexResponseHandoffMode, codexResponseItemPrefix, codexResponsesAsItems, delegationAckFiller, flushTranscriptTailOnSessionEnd, includeStartupContext, initialItems, model, outputModality, prompt, realtimeEndInstructions, realtimeSessionId, realtimeStartInstructions, threadId, transport, version, voiceSessionId |
| `thread/realtime/appendAudio` | audio, threadId |
| `thread/realtime/appendText` | role, text, threadId |
| `thread/realtime/appendSpeech` | text, threadId |
| `thread/realtime/stop` | threadId |
| `thread/timeline/list` | cursor, limit, threadId |
| `thread/realtime/list` | afterPosition, cursor, eventId, fromObservedAtMs, limit, order, requiredThroughPosition, sessionId, snapshotEnd, threadId, toObservedAtMs |
| `thread/realtime/listVoices` | — |
| `review/start` | delivery, target, threadId |
| `model/list` | cursor, includeHidden, limit, modelProvider |
| `account/gatewayOAuth/read` | — |
| `account/gatewayOAuth/login` | — |
| `account/gatewayOAuth/cancel` | — |
| `modelProvider/list` | — |
| `modelProvider/config/write` | settings |
| `modelProvider/default/set` | providerId |
| `modelProvider/capabilities/read` | — |
| `experimentalFeature/list` | cursor, limit, threadId |
| `permissionProfile/list` | cursor, cwd, limit |
| `experimentalFeature/enablement/set` | enablement |
| `remoteControl/enable` | — |
| `remoteControl/disable` | — |
| `remoteControl/status/read` | — |
| `remoteControl/pairing/start` | manualCode |
| `remoteControl/pairing/status` | manualPairingCode, pairingCode |
| `remoteControl/client/list` | cursor, environmentId, limit, order |
| `remoteControl/client/revoke` | clientId, environmentId |
| `collaborationMode/list` | — |
| `mock/experimentalMethod` | value |
| `environment/add` | authBearerToken, connectTimeoutMs, environmentId, execServerUrl, skills, websocketRequestId |
| `environment/info` | environmentId |
| `environment/status` | environmentId |
| `mcpServer/oauth/login` | clientRegistration, environmentId, name, scopes, threadId, timeoutSecs |
| `config/mcpServer/reload` | — |
| `mcpServerStatus/list` | connectorId, cursor, detail, environmentId, limit, serverName, threadId |
| `mcpServer/resource/read` | _meta, connectorId, environmentId, originCallId, server, target, threadId, uri |
| `mcpServer/event/stream/start` | _meta, arguments, name, server, subscriptionId, threadId |
| `mcpServer/event/stream/stop` | subscriptionId |
| `mcpServer/tool/call` | _meta, arguments, environmentId, server, threadId, tool |
| `windowsSandbox/setupStart` | cwd, mode |
| `windowsSandbox/readiness` | — |
| `account/login/start` | — |
| `account/bedrock/discover` | — |
| `account/bedrock/setup` | — |
| `account/gcp/setup` | credentialFile, location, projectId |
| `account/bedrock/checkGovCloudRequirements` | — |
| `account/login/cancel` | loginId |
| `accountSession/list` | refreshWorkspaceMetadata |
| `accountSession/switch` | accountId, allowBrowserLogin, sessionId |
| `account/logout` | — |
| `account/securitySetup/read` | — |
| `account/rateLimits/read` | — |
| `account/rateLimitResetCredit/consume` | creditId, idempotencyKey |
| `account/usage/read` | — |
| `account/voiceSettings/read` | — |
| `account/voiceSettings/write` | voice |
| `account/workspaceMessages/read` | — |
| `account/sendAddCreditsNudgeEmail` | creditType |
| `feedback/upload` | classification, extraLogFiles, includeLogs, reason, tags, threadId |
| `feedback/save` | classification, extraLogFiles, includeLogs, reason, savePath, tags, threadId |
| `command/exec` | command, cwd, disableOutputCap, disableTimeout, env, outputBytesCap, permissionProfile, processId, sandboxPolicy, size, streamStdin, streamStdoutStderr, timeoutMs, tty |
| `command/exec/write` | closeStdin, deltaBase64, processId |
| `command/exec/terminate` | processId |
| `command/exec/resize` | processId, size |
| `process/spawn` | command, cwd, env, outputBytesCap, processHandle, size, streamStdin, streamStdoutStderr, timeoutMs, tty |
| `process/writeStdin` | closeStdin, deltaBase64, processHandle |
| `process/kill` | processHandle |
| `process/resizePty` | processHandle, size |
| `config/read` | cwd, includeLayers |
| `externalAgentConfig/detect` | cwds, includeHome, maxSessionAgeDays, maxSessions, migrationSource, source |
| `externalAgentConfig/import` | migrationItems, migrationSource, providerId, source |
| `externalAgentConfig/import/recordHistory` | itemTypeResults, providerId |
| `externalAgentConfig/import/readHistories` | — |
| `config/value/write` | expectedVersion, filePath, keyPath, mergeStrategy, value |
| `config/batchWrite` | edits, expectedVersion, filePath, reloadUserConfig |
| `configRequirements/read` | — |
| `account/read` | refreshToken |
| `fuzzyFileSearch` | cancellationToken, query, roots |
| `fuzzyFileSearch/sessionStart` | roots, sessionId |
| `fuzzyFileSearch/sessionUpdate` | query, sessionId |
| `fuzzyFileSearch/sessionStop` | sessionId |
