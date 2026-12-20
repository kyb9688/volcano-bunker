using UnityEngine;
using VolcanoBunker.Data;

namespace VolcanoBunker.Player
{
    /// <summary>
    /// 벙커 내부 상호작용 대상 마커 컴포넌트.
    /// </summary>
    public class BunkerInteractable : MonoBehaviour
    {
        public string targetId;
        public BunkerInteractionType interactionType;
        public string promptText = "[E] 상호작용";
    }
}
